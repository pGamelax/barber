# SECURITY — Estratégia de segurança

> Revisão 2 (Fase 0): backend próprio (Fastify + Better Auth + PostgreSQL + R2).
> Revisão 3: Redis removido (ADR-028). Rate limit em memória do processo da API (instância única); sessões no PostgreSQL.
> Segurança e integridade de dados têm prioridade sobre velocidade de implementação.

## 1. Modelo de ameaças (resumo)

| Ameaça | Mitigação principal |
|---|---|
| Usuário de uma barbearia acessa dados de outra | Escopo por `organization_id` na API + RLS forçada no PostgreSQL + FKs compostas + testes de isolamento |
| Cliente acessa dados de outros clientes | Rotas `/customer/*` filtram pelo usuário da sessão; RLS de escopo `customer`; schemas de resposta |
| Chamadas diretas à API ignorando o app | Toda regra validada na API e no banco; o app não é confiável |
| Escalada de função | Função lida do banco a cada requisição; alteração só por OWNER; trigger do último owner; auditoria |
| Reserva duplicada / corrida | Constraint de exclusão + transação |
| Requisição repetida (retry, duplo toque) | `Idempotency-Key` com tabela `idempotency_keys` |
| Roubo de sessão / CSRF | Cookies `httpOnly`/`Secure`/`SameSite`, verificação de `Origin` em mutações por cookie, sessão no secure store no mobile, revogação |
| Força bruta e enumeração de contas | Rate limit (Better Auth + `@fastify/rate-limit` em memória — instância única da API, ADR-028), mensagens genéricas, verificação de e-mail |
| Comprometimento de conta de SUPER_ADMIN | 2FA obrigatório, sessão recente, auditoria, domínio separado |
| Falsificação/reentrega de webhook | Assinatura verificada com corpo bruto, eventos únicos, estados que só avançam, consulta ao gateway |
| Upload malicioso / acesso indevido a arquivos | Chave gerada pelo servidor, URL pré-assinada curta, validação pós-upload, buckets separados |
| Vazamento de credenciais | Credenciais só em API/worker/jobs; tokens restritos; varredura de segredos no CI |
| SQL injection | Drizzle com parâmetros; `sql` bruto só com placeholders; revisão de PR |
| Perda de dados | PITR + dumps criptografados no R2 + testes de restauração (ARCHITECTURE §9) |
| Exposição de detalhes internos | Erros com códigos estáveis; logs detalhados só no servidor, com redação |

## 2. Autenticação (Better Auth)

- Better Auth roda dentro da API (`/v1/auth/*`), com tabelas e sessões no PostgreSQL (sem Redis, ADR-028).
- Métodos: e-mail + senha com verificação de e-mail; Google e Apple (P-16). Hash de senha do Better Auth (scrypt); política mínima de senha validada com Zod.
- **Mobile:** plugin `@better-auth/expo`; o token de sessão fica em `expo-secure-store` (Keychain/Keystore), nunca em AsyncStorage.
- **Web/admin:** cookie `httpOnly`, `Secure`, `SameSite=Lax`, prefixo `__Secure-`; API no mesmo site (P-15).
- **CSRF:** Better Auth valida `Origin` nas suas rotas; a API aplica a mesma verificação (lista de origens permitidas) em toda requisição mutável autenticada por cookie. Requisições do app nativo usam o cabeçalho de sessão, não cookies do navegador.
- **Sessões:** 30 dias com renovação deslizante; revogação de todas as sessões em troca de senha, exclusão de conta e desligamento de SUPER_ADMIN; listagem/encerramento de sessões pelo usuário.
- **SUPER_ADMIN:** 2FA TOTP obrigatório (`twoFactorEnabled`), sessão criada há menos de 12 h para rotas `/v1/admin/*`.
- **Segredo** `BETTER_AUTH_SECRET` distinto por ambiente; rotação documentada.
- **Exclusão de conta** (exigência das lojas): revoga sessões, anonimiza dados pessoais, mantém registros financeiros/fiscais exigidos.

## 3. Autorização

### 3.1 Camada da API (principal)
1. `requireSession` — resolve a sessão com Better Auth; sem sessão → `401`.
2. `requireOrgMember(roles?, permission?)` — em `/v1/orgs/:orgId/*`: carrega o vínculo **ativo** do usuário na organização (consulta indexada, sem cache inicial); ausente → `404` (não revela existência); função insuficiente → `403`.
3. Políticas por módulo (`policies.ts`) para regras dependentes do recurso: ex.: BARBER só altera status de agendamentos em que é o profissional; cliente só cancela os próprios e dentro da janela.
4. Matriz de permissões central (`shared/authz`), testada por tabela de casos para cada função e flag P-19.
5. Funções **não** vão para a sessão/token (ADR-014): mudanças valem na próxima requisição.

### 3.2 Camada do banco (defesa adicional, ADR-021)
- API conecta como `barber_app` (`NOBYPASSRLS`); tabelas de tenant com RLS **habilitada e forçada**.
- `withDbContext` define `app.user_id`, `app.org_id`, `app.scope` com `set_config(..., true)` (local à transação).
- Sem contexto → nenhuma linha. Contexto da organização A → nunca enxerga B. Escopo `public` → somente leitura de organizações publicadas e operacionais.
- `barber_worker` (`BYPASSRLS`) é usado apenas pelo worker e pelo processamento de webhooks, com grants mínimos; cada job tenant-específico carrega e valida o `organization_id` do próprio registro.
- Teste de CI falha se: alguma tabela com `organization_id` não tiver RLS habilitada e forçada; `barber_app` tiver `BYPASSRLS` ou for dono de tabelas.

### 3.3 Matriz de acesso (MVP)

Legenda: **R** leitura, **W** escrita, **—** sem acesso, SA = SUPER_ADMIN. Tudo via API.

| Recurso | Cliente | BARBER | MANAGER | OWNER | SA |
|---|---|---|---|---|---|
| Próprio perfil e sessões | R/W | R/W | R/W | R/W | R/W próprio |
| Organização (dados) | público | R | R/W (exceto campos reservados) | R/W | R/W, suspensão |
| Membros e convites | — | R | R; W de barbeiros se `managers_can_manage_staff` | R/W | R |
| Barbeiros | público | R; W própria bio/foto | R/W (conforme flag) | R/W | R |
| Serviços | público | R | R/W | R/W | R |
| Funcionamento | público | R | R/W | R/W | R |
| Jornada e exceções do profissional | — | R; W próprias se flags P-19 | R/W | R/W | R |
| Clientes da organização | — | R dos que têm agendamento com ele (P-21) | R/W | R/W | R |
| Agendamentos | R/W próprios (criar, cancelar, remarcar) | R/W os seus (status) | R/W | R/W | R |
| Pagamentos | R próprios; criar pagamento | R dos seus atendimentos | R | R | R |
| Planos | R públicos | R | R | R | R/W |
| Assinatura e faturas | — | — | — | R (gestão via web, P-03) | R/W |
| Avaliações | R públicas; W própria | R | R | R | R + moderação |
| Notificações e push tokens | próprios | próprios | próprios | próprios | — |
| Arquivos | upload do próprio avatar | próprio avatar | arquivos da org | arquivos da org | R |
| Auditoria | — | — | — | R da org (P-23) | R |

Regras transversais:
- `organization_id` imutável (trigger) e nunca aceito do corpo da requisição — vem da rota validada.
- Campos reservados (`status`, `slug` após publicação, configurações de pagamento) só alteráveis por OWNER/SA.
- Organização não operacional: invisível no marketplace, sem novos agendamentos online, equipe com acesso conforme P-12. **Dados nunca são apagados.**

## 4. API e entrada/saída

- Todas as rotas com schema Zod de entrada **e** de saída (o serializador remove campos não declarados).
- Limite de tamanho de corpo; `@fastify/helmet`; CORS com lista explícita (sem `*` com credenciais).
- Rate limit global por IP e específico para: autenticação, busca pública, criação de agendamento, uploads.
- IDs são UUID (não sequenciais) em todas as rotas públicas.
- Erros: `{ code, message, requestId }`; `500` sem detalhes; detalhes apenas nos logs.

## 5. Segredos e configuração

| Segredo | Onde pode existir |
|---|---|
| `DATABASE_URL` (`barber_app`) | API |
| `DATABASE_WORKER_URL` (`barber_worker`) | Worker |
| `DATABASE_MIGRATOR_URL` | Somente job de migrations (CI/CD) |
| `BETTER_AUTH_SECRET`, credenciais OAuth Google/Apple | API |
| Tokens R2 (por bucket) | API/worker (arquivos); job de backup (somente bucket de backups) |
| Chave pública de criptografia de backup | Job de backup (a chave privada fica fora da infraestrutura) |
| Chaves do gateway, segredos de webhook | API (verificação) e worker |
| Token Expo Push, chave do provedor de e-mail | Worker |

- Apps (mobile, web, admin no navegador) recebem apenas URL da API e URL da CDN.
- Configuração validada com Zod na inicialização; `.env*` ignorados; `.env.example` sem valores.
- Segredos de produção no gerenciador do provedor de hospedagem/GitHub Environments; varredura de segredos no CI.
- PostgreSQL sem exposição pública: na VPS, escuta só na rede interna do Docker; porta 5432 nunca aberta no firewall (ADR-029).

## 6. Armazenamento (R2)

- Buckets separados: público (CDN), privado (URLs assinadas), backups (isolado, token exclusivo do job).
- Chaves de objeto geradas pelo servidor; o cliente nunca escolhe caminho.
- URLs de upload `PUT` válidas por 5 min, com `Content-Type` e `Content-Length` assinados; tipos permitidos por finalidade (`image/jpeg`, `image/png`, `image/webp`) e tamanho máximo.
- Confirmação pós-upload (`HEAD`) antes de marcar `ready`; objetos inválidos removidos.
- Leitura privada só por URL assinada de curta duração, emitida após autorização.
- Job de limpeza para pendentes e órfãos. Remoção de metadados EXIF de fotos: avaliar na Fase 2.

## 7. Webhooks e pagamentos

- Rota com corpo **bruto** preservado para verificação da assinatura do provedor; verificação de timestamp quando o provedor oferece (anti-replay).
- `insert ... on conflict (provider, provider_event_id) do nothing` + outbox na mesma transação; reentrega responde `200` sem reprocessar.
- Processamento no worker: consulta o gateway antes de efetivar; transições de pagamento só avançam; `processed_at` marcado na mesma transação dos efeitos.
- `Idempotency-Key` própria em toda criação de cobrança (também enviada ao gateway).
- Nenhum dado de cartão trafega pelo backend (checkout/tokenização do provedor).

## 8. Dados pessoais (LGPD)

- Minimização: barbeiro vê apenas nome, telefone e observações de clientes com agendamento com ele (P-21); dados de contato nunca em respostas públicas.
- Logs sem dados pessoais (redação no pino: `authorization`, `cookie`, `password`, `email`, `phone`, `token`); IP armazenado como hash em `audit_logs`.
- Aceite de termos e política de privacidade registrado; exclusão de conta no app; atendimento a solicitações de titulares via suporte.
- Backups criptografados; retenção definida (ARCHITECTURE §9) — dados excluídos desaparecem dos backups ao fim da retenção.

## 9. Auditoria

`audit_logs` (somente inserção/leitura) registra: criação/suspensão de organização, alterações de membros/funções, convites, mudanças de plano/assinatura, cancelamentos pela equipe, configurações de pagamento, todas as ações do SUPER_ADMIN, exclusão de conta.

## 10. Infraestrutura

- Imagens Docker não-root, multi-stage, base atualizada; varredura de vulnerabilidades da imagem no CI.
- Dependências fixadas por lockfile; atualizações de segurança semanais (Dependabot/Renovate).
- TLS em todas as conexões externas (Caddy na VPS).
- VPS: SSH só com chave, login de root desativado, firewall liberando apenas 22/80/443, atualizações automáticas de segurança (ADR-029).
- Princípio do menor privilégio em papéis de banco, tokens R2 e permissões de deploy.

## 11. Testes de segurança obrigatórios

1. Rotas sem sessão → `401`; com sessão sem vínculo → `404`; função insuficiente → `403` (tabela de casos por rota).
2. Isolamento: usuário da organização A não lê/altera nada da B — via API **e** diretamente no banco com `barber_app` e contexto de A.
3. Sem contexto RLS → zero linhas em todas as tabelas de tenant.
4. Escopo `public` não escreve e não lê organizações não publicadas/suspensas/sem assinatura.
5. Rotas de admin negam usuário comum, admin sem 2FA e sessão antiga.
6. Webhook com assinatura inválida rejeitado; reentrega sem efeito duplicado.
7. Upload com tipo/tamanho divergente rejeitado; chave de outra organização inacessível.
8. Teste de catálogo: tabela de tenant sem RLS forçada ou papel da API com `BYPASSRLS` → falha.

## 12. Checklist por PR

- [ ] Rotas novas com schema de entrada e de saída, guard e testes de autorização
- [ ] Tabela nova de tenant com `organization_id`, FK composta, RLS forçada, grants e teste de isolamento
- [ ] Consultas apenas em `repository.ts`, sempre via `withDbContext`
- [ ] Nenhum segredo exposto a apps; variáveis novas no schema de ambiente
- [ ] Erros sem detalhes internos; logs sem dados pessoais
- [ ] Operações críticas auditadas; operações não idempotentes com `Idempotency-Key`
