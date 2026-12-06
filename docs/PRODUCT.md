# PRODUCT — Requisitos do produto

> Fonte: Master Specification do projeto. Este documento organiza os requisitos; não adiciona funcionalidades.
> Pontos em aberto estão marcados com `P-xx` e detalhados em [DECISIONS.md](DECISIONS.md#decisões-pendentes-de-aprovação).

## 1. Visão

Plataforma na qual diversas barbearias cadastram seus estabelecimentos e gerenciam suas operações de forma independente, e na qual clientes descobrem barbearias, consultam serviços e profissionais, verificam disponibilidade e agendam atendimentos.

- Cada barbearia tem ambiente administrativo próprio, sem acesso a dados privados de outras.
- Receita da plataforma: **assinatura mensal das barbearias** (SaaS).
- Pagamentos de clientes por serviços são **independentes** da assinatura.

## 2. Produtos

| Produto | Público | Tecnologia |
|---|---|---|
| App único (iOS, Android **e navegador**) | Clientes, barbeiros, gerentes, proprietários. A gestão da barbearia funciona no celular e no computador (ADR-034) | Expo / React Native (+ react-native-web) |
| Marketplace | Clientes (app; web pública conforme P-14) | App + Next.js |
| Painel administrativo | Equipe da plataforma (SUPER_ADMIN) | Next.js |

## 3. Perfis e funções

Um usuário é uma única conta. As funções vêm dos **relacionamentos** do usuário, não de um campo global:

| Função | Origem | Escopo |
|---|---|---|
| SUPER_ADMIN | Registro em `platform_admins` | Plataforma inteira |
| OWNER | `organization_members.role = owner` | Uma organização |
| MANAGER | `organization_members.role = manager` | Uma organização |
| BARBER | `organization_members.role = barber` + registro em `barbers` | Uma organização |
| CUSTOMER | Qualquer usuário autenticado | Próprios dados; vínculo `customers` criado por organização ao agendar |

Exemplos suportados:
- Proprietário que também atende: `role = owner` + registro em `barbers`.
- Barbeiro em duas barbearias: dois vínculos, um por organização.
- Barbeiro que também é cliente de outra barbearia.

### Permissões por função

**SUPER_ADMIN** — gestão de estabelecimentos, usuários, planos e assinaturas; suspensão de estabelecimentos; indicadores globais; histórico de operações.

**OWNER** — controle do próprio estabelecimento: funcionários, serviços, horários, clientes, financeiro, configurações.

**MANAGER** — gestão operacional: agenda, clientes e profissionais *conforme permissões*. Sem acesso a operações reservadas ao proprietário (financeiro da assinatura, alteração de proprietários, exclusão/suspensão do estabelecimento, configurações de pagamento). Modelo de permissões configuráveis: P-19.

**BARBER** — própria agenda e atendimentos; dados necessários dos clientes atendidos; disponibilidade e bloqueios próprios *conforme permissões* (P-19).

**CUSTOMER** — busca, consulta de serviços, agendamento, pagamento, histórico, avaliações, perfil.

## 4. Funcionalidades — App mobile

O app é único; a navegação é determinada pelo **contexto ativo** (cliente, ou uma organização específica com a função do usuário nela). Usuários com mais de um contexto alternam entre eles por um seletor.

### Área do cliente
- Cadastro e autenticação (métodos: P-16)
- Busca de barbearias, busca por localização
- Filtros: distância, avaliação, serviços
- Página da barbearia: fotos, informações, profissionais, serviços e preços, avaliações
- Consulta de disponibilidade e agendamento
- Pagamento online ou presencial
- Histórico de reservas
- Cancelamento conforme regras da barbearia
- Avaliação de atendimento
- Notificações

### Área do profissional (BARBER)
- Agenda diária e semanal; próximos atendimentos
- Detalhes do agendamento e dados necessários do cliente
- Bloqueio de horários (conforme permissões)
- Histórico de atendimentos

### Área do proprietário e gerente
- Dashboard
- Agenda geral
- Serviços, profissionais, clientes
- Cadastro manual de agendamentos
- Horários de funcionamento, bloqueios e exceções
- Relatórios
- Configurações do estabelecimento

## 5. Marketplace

- Página pública por estabelecimento com URL amigável: `/barbearia/{slug}`.
- Informações: nome, logotipo, fotos, descrição, endereço, localização, telefone, horários, serviços, preços, profissionais, avaliações, disponibilidade.
- Busca textual, filtros e busca por proximidade (geolocalização, PostGIS).
- Somente estabelecimentos **ativos, publicados e com assinatura válida** aparecem.

## 6. Agendamentos

Origens registradas em cada agendamento:
1. `marketplace` — busca no marketplace
2. `direct_link` — link público individual da barbearia
3. `manual` — cadastrado pela equipe

Fluxo: estabelecimento → serviço(s) → profissional → data/horário → confirmação (→ pagamento, se online).

Estados: `PENDING`, `CONFIRMED`, `COMPLETED`, `CANCELLED`, `NO_SHOW`.
Regras completas (disponibilidade, conflitos, transições, fuso horário): [DATABASE.md — Módulo de agendamento](DATABASE.md#7-módulo-de-agendamento).

## 7. Pagamentos de clientes

- Presencial, online (PIX; cartão quando o provedor permitir).
- Nenhum dado sensível de cartão é armazenado.
- Confirmação **somente por webhook** validado; nunca pelo retorno do app.
- Idempotência em criação de pagamentos e processamento de webhooks.
- Gateway e modelo de recebimento: P-01, P-02.

## 8. Assinaturas (SaaS)

- Planos, preços, limites por plano, funcionalidades habilitadas.
- Assinaturas com períodos de cobrança, renovação, cancelamento, inadimplência e histórico financeiro.
- Dados de estabelecimentos com assinatura vencida **nunca são apagados**.
- O controle de acesso por plano/assinatura é feito no backend.
- Planos iniciais, trial e regras de inadimplência: P-11, P-12. Canal de venda: P-03.

## 9. Notificações

Confirmação, lembrete, cancelamento, alteração de horário, confirmação de pagamento, avisos de assinatura, notificações administrativas. Push via Expo Notifications, processadas de forma assíncrona.

## 10. Requisitos não funcionais

- Segurança e isolamento entre organizações (RLS em todas as tabelas expostas).
- Integridade: conflitos de agenda impedidos no PostgreSQL, inclusive sob concorrência.
- Horários armazenados em `timestamptz`, exibidos no fuso do estabelecimento.
- Interface mobile-first, acessível, com estados de carregamento, vazio e erro; Android e iOS.
- Conformidade com LGPD (dados pessoais de clientes) e exigências das lojas (ex.: exclusão de conta no app).
- Idioma inicial pt-BR e moeda BRL (P-22).

## 11. Fora do escopo atual

Itens não definidos na especificação e que **não** serão implementados sem aprovação: site de vendas da plataforma (adiado; a página de assinatura será necessária antes da cobrança, ADR-034), programa de fidelidade, venda de produtos, comissões de barbeiros, chat, múltiplas moedas, múltiplos idiomas.

## 12. Glossário

| Termo | Significado |
|---|---|
| Organização / estabelecimento / tenant | Uma barbearia cadastrada |
| Membro | Usuário vinculado a uma organização com uma função |
| Profissional / barbeiro | Registro em `barbers` que pode receber agendamentos |
| Cliente da organização | Registro em `customers` (pode ou não ter conta no app) |
| Contexto ativo | Perfil/organização selecionado no app que define a navegação |
| Slot | Horário inicial disponível para um conjunto de serviços com um barbeiro |
