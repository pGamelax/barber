# DECISIONS

Parte 1: decisões arquiteturais (ADRs).
Parte 2: decisões que precisam de aprovação do responsável pelo produto.

Status: **Proposta** · **Aprovada** · **Substituída**.

---

## Parte 1 — Decisões arquiteturais

### ADR-055 — Remarcar e encaixe
**Status:** Aprovada (2026-12-06, entrega B do pedido "faça todos")
**Remarcar (`POST /appointments/:id/reschedule`):** dono e gerente; só pendente ou confirmado que ainda não começou. Muda horário e/ou profissional; serviços, duração e preço continuam os gravados no agendamento. Outro profissional precisa fazer todos os serviços (`SERVICE_NOT_OFFERED`). Horários para remarcar: `GET /appointments/:id/slots` (sem contar o próprio agendamento).
**Concorrência:** `moveAppointment()` (ao lado de `insertAppointment()`, ADR-038) trava o profissional de destino antes do UPDATE; sobreposição → `23P01` → `409 SLOT_UNAVAILABLE`.
**Encaixe:** opção `fit` ao agendar, ao listar horários e ao remarcar: aceita horários das 06:00 às 23:00 fora do expediente, do almoço e de bloqueios. **Nunca sobre outro cliente**: `appointments_no_overlap` é inegociável. Fica na auditoria (`fit: true`).
**Lembretes:** `appointment_reminders` passa a guardar o horário (`starts_at`, na chave): o novo horário ganha os próprios lembretes; a antecedência conta da remarcação (`appointments.rescheduled_at`).
**Aviso:** cliente com conta recebe e-mail "Horário remarcado" (antigo → novo) e push. Auditoria `appointment.reschedule` com de/para.
**Apps:** no computador, arrastar o bloco na grade (para cima/baixo muda a hora, de 15 em 15 min; para o lado muda o profissional) e confirmar; fora do expediente, "Encaixar mesmo assim". No detalhe (celular e computador): "Remarcar" com profissional, dia, horário e o interruptor "Encaixe"; o mesmo interruptor no novo agendamento.

### ADR-054 — Caixa: receber o atendimento e fechar o dia
**Status:** Aprovada (2026-12-06, Fase 5, entrega 1; regras de dinheiro em P-33, implementadas como recomendação)
**Receber (`POST /appointments/:id/checkout`):** forma (dinheiro, Pix, débito, crédito, outro), desconto e gorjeta. Só a partir do horário de início; confirmado vira concluído na mesma transação; concluído sem recebimento pode ser recebido depois. Uma linha em `payments` por recebimento: `amount = gross − discount` (check no banco), no máximo um recebimento válido por agendamento (índice único parcial). Valor bruto = total do agendamento.
**Quem:** dono e gerente recebem qualquer atendimento; o barbeiro só os próprios (de outro: 404). Estorno, caixa do dia e fechamento: só dono e gerente.
**Estorno:** nunca apaga; marca `voided_at`, quem e o motivo (mín. 3 caracteres). Sai dos totais e o atendimento volta para "a receber".
**Caixa do dia (`GET /cash/:date`, dia no fuso da barbearia):** totais por forma, gorjetas, descontos, número de atendimentos, lista de recebimentos (estornados riscados), concluídos sem recebimento ("a receber") e dinheiro esperado na gaveta (dinheiro recebido + gorjetas em dinheiro).
**Fechamento (`PUT /cash/:date/closing`):** dinheiro contado, observação; guarda os totais do momento e a diferença; pode fechar de novo (corrige). Tudo na auditoria (`payment.create`, `payment.void`, `cash.close`).
**Banco:** `payments` e `cash_closings` com RLS forçada, FKs compostas, `organization_id` imutável e sem DELETE.
**Apps:** detalhe do agendamento com "Receber" (forma em botões, desconto, gorjeta, total na hora) e o recebimento depois de pago; nova aba **Financeiro** (oculta para barbeiro) com o caixa do dia.

### ADR-053 — Assinatura da barbearia pelo Asaas (valor base + por profissional)
**Status:** Aprovada (2026-12-06, Fase 4, entrega 3; P-01 Asaas e P-11 por profissional aprovados; valores ainda a definir)
**Preço:** `BILLING_BASE_CENTS + BILLING_PER_BARBER_CENTS × profissionais ativos` (mínimo 1), mensal. Sem chave do Asaas ou sem preços configurados, a assinatura aparece como "em breve" (nada de valor inventado).
**Assinar (só o dono):** CPF ou CNPJ (dígitos verificadores conferidos; o Asaas exige) → cliente no Asaas (`externalReference` = barbearia) → assinatura mensal com `billingType: UNDEFINED` (a página de pagamento do Asaas oferece Pix, boleto e cartão), primeira cobrança no fim do teste grátis → a API devolve a página da cobrança. Cada passo é gravado antes do próximo; repetir não cria outra assinatura (devolve a cobrança em aberto). 400 do Asaas vira erro de campo com a mensagem dele; o resto, `502 BILLING_PROVIDER_ERROR`.
**Webhook:** `POST /v1/webhooks/asaas`. O Asaas não assina o corpo: confere o token do cabeçalho `asaas-access-token` em tempo constante; sem token configurado, recusa (503). `app.billing_record_event()` grava o evento pela chave `id` (reentregas ignoradas, entrega "ao menos uma vez") e agenda o processamento no outbox na mesma transação; responde 200 rápido.
**Processamento (worker, fila `billing`):** pago (`PAYMENT_CONFIRMED`/`RECEIVED`) → ativa até um mês depois do vencimento; vencido (`PAYMENT_OVERDUE`) → atrasada com 7 dias de carência (P-12); nova cobrança → guarda a página para "Pagar agora"; assinatura removida/inativada → cancelada. `paid_through` guarda o vencimento pago mais recente: evento de cobrança mais antiga não regride o estado. Tudo na auditoria.
**Valor acompanha a equipe:** tarefa diária (fila `billing-sync`) recalcula e, se mudou, atualiza a assinatura no Asaas (inclusive a cobrança em aberto).
**Sem assinatura válida (P-12):** a página sai do ar (regra que já existia em `app.published_org_ids()`) e o painel fica só leitura: qualquer escrita em `/v1/orgs/:id` responde `402 SUBSCRIPTION_REQUIRED`, menos a própria assinatura. Dados preservados.
**Apps:** Mais › Assinatura (situação, preço detalhado, assinar, pagar agora); selo e aviso no início (teste acabando, atrasada, vencida). Nos apps de celular (iPhone e Android) só a situação, sem preço nem botão: a assinatura é vendida pela web (P-03).
**Segurança:** chave e token só no `.env`; `billing_events` com RLS forçada, sem acesso direto da API.

### ADR-052 — Push no celular (Expo) para cliente e barbearia
**Status:** Aprovada (2026-12-06, Fase 4, entrega 2; canal escolhido pelo responsável)
**Avisos:** cliente: horário confirmado, cancelado pela barbearia (com motivo) e os lembretes de 24 h e 2 h (junto do e-mail, ADR-051). Barbearia (dono, gerentes e o profissional do horário, se tiver conta; nunca quem fez a ação): agendamento novo, pedido para confirmar e cancelamento pelo cliente. Tocar no aviso abre a tela (agenda do dia, Meus horários, página da barbearia).
**Aparelhos:** `push_tokens` (token da Expo, conta, app, plataforma), escopo `self` com RLS forçada: cada pessoa só vê e apaga os seus. Registrar usa `app.claim_push_token()` (SECURITY DEFINER): quem tem o token está com o aparelho e passa a ser o dono dele (troca de conta no mesmo celular). Sair da conta remove o aparelho; excluir a conta apaga todos.
**Envio:** evento `push.send` no outbox na mesma transação da mudança, só com as contas (os tokens são buscados pelo worker na hora do envio). Fila `push` → serviço de push da Expo por HTTP, em lotes de 100; `DeviceNotRegistered` apaga o token; 4xx é permanente, 429/5xx repetem. `EXPO_ACCESS_TOKEN` opcional.
**Permissão:** a gestão pede ao entrar; o app do cliente só depois de marcar um horário (e registra em silêncio se já tiver permissão). Web e Expo Go: sem push, sem erro.
**Dependência nova:** `expo-notifications` ~58.1.11 nos dois apps (o pacote oficial do Expo para push).

### ADR-051 — Lembretes ao cliente por e-mail (24 h e 2 h antes)
**Status:** Aprovada (2026-12-06, Fase 4, entrega 1; canais escolhidos pelo responsável: e-mail 24 h e 2 h antes, push depois)
**Como:** uma varredura do worker a cada 5 min (fila `reminders`, agendada no pg-boss) grava em `appointment_reminders` (chave agendamento + tipo) os lembretes que entraram na janela e, **na mesma transação**, o e-mail no outbox. Sem um job por agendamento: cancelar, remarcar ou mudar status não deixa job órfão, e o worker parado por um tempo só retoma (a janela evita lembrete atrasado demais).
**Regras:** só horários **confirmados**. 24 h: marcado com mais de 24 h de antecedência e ainda a mais de 3 h. 2 h: marcado com mais de 3 h de antecedência. Assim ninguém recebe lembrete colado à confirmação. Só clientes com conta (e-mail confirmado), como no ADR-049; para os outros a linha é gravada (não reprocessa) sem e-mail. O texto traz o prazo para cancelar pelo app.
**Segurança:** `appointment_reminders` tem `organization_id`, FK composta para `appointments` e RLS habilitada e forçada; a API (`barber_app`) não tem grant; só o worker (BYPASSRLS, grants mínimos) lê e grava.

### ADR-050 — Aba Clientes na gestão
**Status:** Aprovada (2026-12-06, Fase 3, entrega 3c)
**API:** `GET /v1/orgs/:orgId/customers/list` (busca por nome, telefone com 4+ dígitos e e-mail; ordem "mais recentes" = último ou próximo horário, senão o cadastro, ou A–Z; 50 por página), `GET/PATCH /v1/orgs/:orgId/customers/:id` e `POST /v1/orgs/:orgId/customers`. A busca rápida do agendamento (`GET /customers?q=`) continua como estava. Tudo no escopo `tenant` (RLS).
**Quem vê o quê:** dono e gerente veem e editam todos. Barbeiro (P-21) vê só clientes com horário com ele; visitas, faltas, total e histórico contam só os atendimentos dele; e-mail oculto e fora da busca; não cadastra nem edita (403). Ficha de cliente que ele não atendeu → 404.
**Regras:** telefone único por barbearia (`409 CUSTOMER_PHONE_TAKEN`, com o id de quem já tem, para o app avisar "Este telefone já é de …"). Auditoria `customer.create`/`customer.update` só com os nomes dos campos alterados, sem dados pessoais. Cliente com conta no app ("Usa o app") recebe os e-mails no endereço da conta.
**App:** lista com busca e ordem; ficha com WhatsApp/Ligar/Agendar (abre o agendamento com o cliente escolhido), números, observações internas e histórico (próximos e anteriores). No computador, lista à esquerda e ficha à direita. A aba aparece também para o barbeiro.

### ADR-049 — E-mails de agendamento para o cliente e QR code do link
**Status:** Aprovada (2026-12-06, Fase 3, entrega 3b)
**Quando:** pedido recebido (barbearia confirma na mão), horário confirmado (automático, quando a equipe confirma um pedido ou quando a equipe marca para um cliente com conta), cancelado pela barbearia (com o motivo, se houver) e cancelado pelo próprio cliente. Concluir e falta não geram e-mail; horário que já passou também não.
**Para quem:** só clientes com conta, para o e-mail da conta (confirmado no cadastro). Cliente cadastrado só pela equipe, mesmo com e-mail digitado, não recebe: endereço não confirmado e sem aceite da pessoa. A barbearia não recebe e-mail por agendamento (a agenda já mostra; notificações da equipe entram com push na Fase 4/6).
**Como:** `notifyCustomer()` grava o evento no outbox **na mesma transação** da mudança (some se ela falhar); o worker envia pela fila `email` com a chave de idempotência do evento (sem duplicar em retentativas). O payload é um instantâneo (data por extenso no fuso da barbearia, serviços, total, endereço, prazo de cancelamento); os links (Meus horários, marcar outro horário) são montados no worker com `CLIENT_PUBLIC_URL`. HTML escapado e versão em texto. Lembretes antes do horário ficam na Fase 4.
**QR code:** gerado no app de gestão a partir do link `/s/<slug>` (correção de erro M, margem de 4 módulos, preto no branco), com cartaz para imprimir na web. Dependência nova: `qrcode-generator` 2.0.4 (MIT, sem dependências, ~20 KB), escolhida por gerar a matriz sem módulo nativo; o desenho usa `react-native-svg`, que já existe.

### ADR-048 — Publicar a página de agendamento e link compartilhado com prévia
**Status:** Aprovada (2026-12-06, Fase 3, entrega 3a)
**Publicar:** `GET/PUT /v1/orgs/:orgId/publication`. Qualquer membro vê o checklist; só o proprietário publica ou tira do ar. Publicar exige endereço (rua e cidade), ao menos um serviço ativo, um profissional ativo que aceite agendamento online e faça um serviço ativo, e horário de funcionamento; senão `409 PUBLISH_NOT_READY` com `details.missing`. Localização no mapa só avisa (sem ela a barbearia não aparece em "Perto de você", ADR-047). Tirar do ar nunca é bloqueado e não cancela horários marcados. Ambos ficam na auditoria.
**Link compartilhado:** `/s/<slug>`, servido pela API (fora de `/v1`): HTML mínimo com Open Graph (nome, descrição ou "Agende seu horário online · bairro, cidade. A partir de R$ X") e redirecionamento imediato para `<CLIENT_PUBLIC_URL>/b/<slug>`. Motivo: WhatsApp e redes não executam o app (JavaScript), então precisam de HTML pronto; o app do cliente segue estático. Tudo escapado, CSP `default-src 'none'`, cache de 5 min; barbearia fora do ar → 404 sem dados. Em desenvolvimento, se `CLIENT_PUBLIC_URL` aponta para localhost, o destino usa o host de quem pediu (celular na rede local).
**Produção (pendente com P-15):** o proxy do domínio público encaminha `/s/*` para a API e o app usa `EXPO_PUBLIC_SHARE_URL` com esse domínio. Sem logo ainda (R2), a prévia não tem imagem.

### ADR-047 — Cliente encontra barbearias por proximidade (raio em km)
**Status:** Aprovada (2026-12-06, pedido do responsável pelo produto). Altera ADR-030/ADR-043: o app do cliente deixa de depender do link; o link `/b/<slug>` continua funcionando.
**Localização da barbearia:** `organizations.latitude/longitude` (`double precision`, as duas ou nenhuma, faixas válidas por check). O dono marca na gestão com o GPS do aparelho estando na barbearia ("Usar minha localização atual", em Configurações › Endereço). Barbearia sem coordenadas não aparece na busca por proximidade (só pelo link). Confirmação no mapa e geocodificação paga continuam em P-09.
**Busca:** `GET /v1/public/orgs/nearby?lat&lng&radiusKm` (raio 0,5–50 km, padrão 5; app oferece 1/3/5/10/20), escopo `public` (só publicadas com assinatura válida, mesma RLS do ADR-045). Caixa de latitude/longitude (usa índice) + distância haversine em SQL, ordenada pela distância, até 50 resultados, com o menor preço de serviço ativo. **Sem PostGIS**: poucas barbearias por região, a conta direta é suficiente e evita extensão nova no Postgres; revisitar no marketplace.
**Localização do cliente:** GPS do aparelho (`expo-location`, só enquanto usa o app; nada é gravado no servidor). Sem permissão, pelo CEP: `GET /v1/public/cep/:cep/location` (BrasilAPI v2, cache de 24 h, 20/min por IP; `404 CEP_NOT_FOUND` quando o CEP não tem coordenadas). O raio escolhido fica no aparelho.
**App do cliente:** abas "Perto de você" (início), "Meus horários" e "Conta"; a página da barbearia ganhou "Voltar". Slugs `nearby` e `perto` reservados.
**Dependência nova:** `expo-location` (SDK 58), nos dois apps.

### ADR-046 — Fotos de profissionais no banco (até o R2) e teclado no celular
**Status:** Aprovada (2026-12-06, pedido do responsável pelo produto; armazenamento provisório até configurar o R2)
**Foto:** o app escolhe da galeria, recorta quadrada e reduz para 512 px em JPEG (~5–60 KB) antes de enviar. A API confere o conteúdo real (assinatura JPEG/PNG/WebP, não a extensão) e o limite de 400 KB, e guarda em `media_files` (bytea, RLS por barbearia, FK composta a partir de `barbers.photo_media_id`). Trocar apaga a anterior. Quem troca: quem pode editar o perfil (dono; gerente conforme ADR-039) ou o próprio profissional.
**Exibição:** `GET /v1/media/:id`, público por id aleatório (muda a cada foto), via `app.media_get()` que devolve só tipo e bytes; `Cache-Control: immutable`, `nosniff`, CSP `default-src 'none'` e `Cross-Origin-Resource-Policy: cross-origin` (os apps ficam em outro endereço).
**Por que no banco agora:** o R2 ainda não está configurado (P-28/P-30). Imagens pequenas e poucas cabem no Postgres, entram no backup e não exigem outra peça. Quando o R2 estiver pronto, `media_files` vira só índice e os bytes migram (o endereço `/v1/media/:id` continua).
**Teclado:** `react-native-keyboard-controller` (incluído no Expo Go) com `react-native-reanimated`: no celular a tela rola para o campo focado ficar acima do teclado; na web o navegador já faz isso, então a versão web (`KeyboardScroll.tsx`) não carrega a biblioteca.
**Dependências novas:** `expo-image-picker`, `expo-image-manipulator` (gestão); `react-native-keyboard-controller`, `react-native-reanimated`, `react-native-worklets` (os dois apps), nas versões do SDK 58.

### ADR-045 — Agendamento pelo cliente: leituras públicas, gravação no escopo da barbearia
**Status:** Aprovada (2026-12-06, dentro da Fase 3 aprovada)
**Leitura pública** (`/v1/public/orgs/:slug`, escopo `public`): só barbearias publicadas com assinatura válida (RLS `public_read` + `app.published_org_ids()`). Profissionais aparecem se aceitam agendamento online e fazem ao menos um serviço ativo. A ocupação vem de `app.public_busy()` (SECURITY DEFINER): **só intervalos** (profissional, início, fim), sem cliente, serviço, valor ou motivo, e nada de barbearia não publicada.
**Horários para o cliente:** mesmo motor da gestão, com antecedência mínima e horizonte da barbearia. "Qualquer profissional" devolve, para cada horário, quem pode atender; ao agendar, vai para o menos ocupado no dia e, se outro cliente levar aquele profissional no mesmo instante, tenta o próximo (savepoint), antes de responder `409 SLOT_UNAVAILABLE`.
**Gravação:** depois de a API conferir barbearia publicada, horário oferecido, e-mail confirmado e `Idempotency-Key`, o agendamento é gravado no escopo `tenant` da barbearia (o cliente não tem política de escrita própria), pelo `insertAppointment()` (ADR-038). O cliente fica ligado à conta (`customers.user_id`, um por barbearia). Status: confirmado ou aguardando, conforme a barbearia (P-05). Origem `direct_link`.
**Idempotência:** `booking_idempotency (organization_id, user_id, key)`; a mesma chave devolve o mesmo agendamento, inclusive em pedidos simultâneos (o segundo desfaz a própria transação e lê o do primeiro).
**Meus horários e cancelamento:** leitura no escopo `customer` (só os próprios, com nome da barbearia e do profissional via `app.current_customer_org_ids()`); cancelamento pelo cliente até `cancellation_window_minutes` antes do início (P-04), gravado no escopo da barbearia com auditoria.
**App do cliente (`apps/cliente`):** a página da barbearia (`/b/<slug>`) abre sem conta; a conta só é pedida na confirmação, e o app guarda a escolha para voltar a ela depois de entrar, criar a conta e confirmar o e-mail. Fora de produção, a API também aceita como destino dos links de e-mail (`callbackURL`) endereços da rede local. Tamanho medido na primeira abertura: ~497 KB de JS compactado, acima da meta de 350 KB do ADR-043 — redução fica como melhoria (tree shaking, import de `@barber/shared` só do necessário).
**Banco desatualizado:** tabela/coluna inexistente (migration não aplicada) responde `503 DATABASE_OUTDATED` com a instrução `pnpm db:migrate` fora de produção.

### ADR-044 — Regras da agenda na gestão
**Status:** Aprovada (2026-12-06, dentro da Fase 3 aprovada; ajustável pelo responsável pelo produto)
**Horários livres:** função pura (`modules/scheduling`) com conversão de fuso própria (Intl, sem dependência): funcionamento ∩ jornada − folgas/bloqueios − agendamentos ativos; inícios na grade do relógio local (`booking_slot_interval_minutes`); a ocupação inteira (serviços em sequência + intervalo do último, P-08) precisa caber numa janela livre. Hora inexistente no horário de verão não é oferecida.
**Agendamento pela equipe:** dono e gerente. Precisa caber no horário de trabalho do profissional naquele dia; sem antecedência mínima nem horizonte, mas nunca no passado. Agendar fora do horário (P-20) fica para depois. Entra como **confirmado**. Preço e duração vêm do catálogo no momento e ficam gravados (`appointment_services`).
**Cliente na gestão:** escolhido por busca (nome, e-mail ou parte do telefone) ou criado na hora; mesmo telefone na mesma barbearia reaproveita o cadastro em vez de duplicar.
**Quem vê e muda:** dono e gerente veem todos os profissionais e mudam qualquer status. Barbeiro vê só a própria agenda (P-21), confirma pendentes e marca concluído/não compareceu nos próprios atendimentos; não cancela nem agenda pela gestão. Concluir e "não compareceu" só a partir do horário de início. O banco continua validando as transições (trigger).

### ADR-043 — App do cliente em Expo (web + celular), no lugar da página Next.js
**Status:** Aprovada (2026-12-06, proposta pelo responsável pelo produto)
**Decisão:** o agendamento pelo cliente é um segundo app Expo (`apps/cliente`), exportado para web (o link que a barbearia divulga, sem instalar nada) e, mais tarde, publicado nas lojas. Substitui o `apps/web` em Next.js previsto no P-14. Os dois apps (gestão e cliente) compartilham tema e componentes num pacote do monorepo.
**Cuidados:** (1) prévia do link (WhatsApp/Instagram): o servidor entrega a página de cada barbearia já com título, cidade e imagem nas meta tags Open Graph; (2) peso: o app do cliente fica enxuto (meta: < 350 KB de JS compactado na primeira abertura); (3) SEO de busca orgânica fica abaixo de uma página renderizada no servidor — aceitável enquanto o cliente chega pelo link da barbearia; reavaliar no marketplace.
**Identificação do cliente (P-16):** conta com e-mail e senha agora; "Entrar com Google" em seguida (depende de configurar o OAuth). Sem agendamento anônimo.
**Regras de agendamento adotadas como recomendado:** confirmação automática por padrão, configurável (P-05); cliente cancela sozinho até 2 h antes, configurável (P-04, sem estorno enquanto o pagamento for presencial).

### ADR-042 — Regras de horários (funcionamento, jornadas, folgas e bloqueios)
**Status:** Aprovada (2026-12-06, recomendações aceitas pelo responsável pelo produto)
**Funcionamento:** faixas semanais por dia (várias por dia, ex.: 9–12 e 13–19), em hora local do fuso da barbearia, de 5 em 5 minutos, até 24:00. Dia sem faixa = fechado. Faixas do mesmo dia não se sobrepõem: o banco recusa (`EXCLUDE … tsrange '[)'`), e encostar é permitido.
**Jornada do profissional:** sem faixas próprias, segue o funcionamento. Com faixas próprias, cada uma precisa caber inteira numa faixa de funcionamento do mesmo dia (verificado na API ao salvar). Se o dono reduzir o funcionamento depois, vale a interseção (DATABASE §8.2): ninguém atende com a barbearia fechada.
**Folgas, fechamentos e bloqueios:** `availability_exceptions` com instantes reais (`timestamptz`), convertidos pelo banco a partir de data/hora local no fuso da barbearia. Dia inteiro vai da meia-noite do primeiro dia à meia-noite seguinte ao último (até 1 ano). Sem profissional = barbearia inteira fechada. Por enquanto só exceções de indisponibilidade; disponibilidade extra (`available`) fica para quando a agenda pedir. Feriados: o dono cadastra os dias em que fecha, sem lista automática.
**Quem altera:** dono e gerente: tudo. Barbeiro: a própria jornada e as próprias folgas se "Barbeiros ajustam o próprio horário"; os próprios bloqueios de horário se "Barbeiros bloqueiam horários" (P-19). Todos da equipe consultam.

### ADR-041 — Visual "Cadeira" (direção B) no app de gestão
**Status:** Aprovada (2026-12-06, escolhida pelo responsável pelo produto entre duas direções desenhadas)
**Decisão:** cores do ADR-037 mantidas. Títulos e números em **Space Grotesk** (carregada com `expo-font`, igual em iOS, Android e web); texto corrido na fonte do sistema (San Francisco, Roboto, Segoe), que já é próxima e não pesa no download. Cartões grandes com cantos de 20–24 px, botões e seleções em pílula, seleção em creme e verde só na ação principal, no item ativo e no botão flutuante "+".
**Navegação:** abas fixas da barbearia — Hoje · Agenda · Clientes · Equipe · Mais (barbeiro: Hoje · Agenda · Mais). No celular, barra em pílula flutuante; no computador (≥ 900 px), menu lateral. A barbearia atual aparece no topo e troca por ali. Serviços, Dados e regras e Conta ficam em "Mais". Agenda e Clientes mostram "em breve" até as fases deles.
**Dependências novas:** `expo-font` e `@expo-google-fonts/space-grotesk` (fonte com licença OFL, empacotada no app; sem requisição ao Google em tempo de uso).

### ADR-040 — Um app para a gestão e outro para o cliente
**Status:** Aprovada (2026-12-06). **Substitui em parte o ADR-034** (que previa um app único para todos).
**Contexto:** um app só obriga a loja, as avaliações e a navegação a falar com dois públicos; o seletor "cliente ou barbearia" era a parte mais confusa do app.
**Decisão:** o app Expo atual (`apps/mobile`) é o **app de gestão** (proprietário, gerente, barbeiro), em iOS, Android e web. O cliente agenda, no lançamento, pela **página web da barbearia** (P-14), sem instalar nada. O **app do cliente** vem depois, junto do marketplace, como outro app no mesmo monorepo, com a mesma conta e a mesma API; componentes visuais e regras ficam em pacotes compartilhados quando o segundo app existir.
**Consequências:** a área "Agendar um horário" sai do app de gestão; o início leva direto à barbearia. Duas páginas nas lojas e dois ciclos de revisão quando o app do cliente existir. Nomes dos dois apps: com o P-10.

### ADR-039 — Equipe: convites por e-mail e quem gerencia quem
**Status:** Aprovada (2026-12-06; regras de permissão implementadas como recomendado, ajustáveis pelo responsável pelo produto)
**Convite:** token aleatório de 32 bytes enviado só no e-mail; o banco guarda apenas o SHA-256 (quem lê o banco ou um backup não consegue aceitar convites). Vale 7 dias, uso único, um convite pendente por e-mail em cada barbearia (convite vencido é cancelado ao enviar outro). O link abre `/convite?token=…` no app (`APP_PUBLIC_URL`).
**Aceite:** função `app.accept_invitation()` (SECURITY DEFINER, dona `barber_definer`) trava o convite e só aceita se o e-mail da conta for o do convite **e estiver confirmado**, impedindo que alguém crie conta com o e-mail de outra pessoa e entre na equipe. Ela cria (ou reativa) o vínculo, liga o perfil de profissional indicado ou cria um novo para barbeiros, e registra auditoria — tudo na mesma transação.
**Quem gerencia:** proprietário gerencia todos (exceto outros proprietários e a si mesmo, que não mudam por aqui). Gerente gerencia **apenas barbeiros**, e só com `managers_can_manage_staff` ligado (P-19); nunca convida, promove, desativa ou edita o perfil de gerentes ou do proprietário. Dono e gerente sempre podem criar o próprio perfil de profissional ("eu também atendo"). A API confere tudo; o app só esconde botões.
**Profissional sem app (P-13):** `barbers.user_id` nulo; o convite pode apontar para esse perfil, e a conta o assume ao aceitar (agenda e serviços preservados).
**Desativar acesso:** o vínculo fica `disabled` (sem acesso ao painel) e o perfil de profissional sai da agenda; reativar devolve os dois. Nada é apagado.

### ADR-038 — Reservas entram em fila por barbeiro antes de gravar
**Status:** Aprovada (2026-12-06)
**Contexto:** no CI (Windows), 30 reservas simultâneas no mesmo horário resultaram em 14 impasses (`40P01`) e 16 tempos esgotados (`57014`), sem nenhuma reserva gravada. O retrato do banco mostrou inserções esperando umas pelas outras (`transactionid`), em ciclo: inserções concorrentes numa constraint de exclusão enxergam a linha ainda não confirmada da outra e esperam; o Postgres desfaz um impasse por vez, a cada `deadlock_timeout` (1 s).
**Decisão:** todo agendamento é gravado por `insertAppointment()` (`apps/api/src/modules/appointments/booking.ts`), que antes trava a linha do barbeiro com `SELECT … FOR NO KEY UPDATE`. Reservas do mesmo barbeiro entram em fila; a seguinte encontra a anterior já confirmada e recebe `23P01` → `409 SLOT_UNAVAILABLE` na hora. `appointments_no_overlap` continua sendo a garantia final.
**Por que `FOR NO KEY UPDATE`:** serializa quem reserva sem bloquear verificações de chave estrangeira de outras tabelas que apontam para o barbeiro.
**Prova:** teste determinístico verifica que a segunda reserva espera na trava do barbeiro, e não no INSERT (sem a trava, o teste falha); 5 rodadas de 30 reservas simultâneas com limite de 5 s.

### ADR-037 — Tema escuro 60-30-10
**Status:** Aprovada (2026-12-06, definido pelo responsável pelo produto)
**Decisão:** 60% grafite `#15171C` (fundo e superfícies), 30% creme `#E6DCC8` (textos, chips selecionados, elementos secundários), 10% verde `#3BE38B` (ação principal, foco, estado ativo, marca). Tokens em `apps/mobile/src/ui/theme.ts`, espelhados em `apps/admin/src/app/globals.css`.
**Regras de contraste (WCAG):** todo texto ≥ 4,5:1 (creme sobre cartão 11,9:1; verde sobre cartão 9,6:1; grafite sobre verde 10,7:1; texto de apoio 5,2:1); bordas de campo ≥ 3:1 (`#716E68`, 3,17:1). Verde nunca sobre fundo claro (1,67:1): nos e-mails, que abrem em fundo claro, o verde aparece só dentro de botão grafite.
**Uso do verde:** reservado à ação principal de cada tela, interruptores ligados, foco e marca; seleção em chips usa creme para o verde continuar raro.

### ADR-036 — Busca de endereço por CEP pela nossa API (ViaCEP + BrasilAPI)
**Status:** Aprovada (2026-12-06, pedido do responsável pelo produto)
**Decisão:** `GET /v1/cep/:cep` (exige login, 30 buscas/min) consulta o ViaCEP e, se ele falhar ou não conhecer o CEP, a BrasilAPI v2. Cache em memória: 24 h para encontrados, 1 h para inexistentes. Os dois fora do ar → `503 CEP_SERVICE_UNAVAILABLE` e o app pede preenchimento manual.
**Por que na API, e não direto do app:** um lugar só para trocar de provedor, reserva automática, cache compartilhado, e os serviços veem o IP do servidor, não o do usuário. Sem chave de API nem custo.

### ADR-035 — Administrador da plataforma só entra com e-mail, senha e 2FA
**Status:** Aprovada (Fase 1, entrega 4)
**Contexto:** o plugin de 2FA do Better Auth exige o código apenas nos logins por e-mail/senha; o login social cria sessão sem pedir o código.
**Decisão:** `requirePlatformAdmin` recusa (`403 ADMIN_SOCIAL_LOGIN_NOT_ALLOWED`) contas de SUPER_ADMIN que tenham qualquer login social vinculado. Com isso, toda sessão de administrador passou por senha + TOTP. Somado a: 2FA ativo, sessão com menos de 12 h, painel servido como arquivos estáticos sem segredo.
**Limite conhecido:** sessões abertas *antes* de o 2FA ser ativado continuam válidas até expirarem pela regra de 12 h.

### ADR-034 — Gestão da barbearia no app Expo, também no navegador
**Status:** Aprovada (2026-12-05); o "app único para cliente e equipe" foi **substituído pelo ADR-040**
**Decisão:** o app Expo é o produto único para cliente, barbeiro, gerente e proprietário, publicado em iOS, Android **e web** (Expo Router + react-native-web, ex.: `painel.<domínio>`). As telas de gestão são escritas uma vez e ganham layout para tela larga no navegador. Next.js continua só para o painel do SUPER_ADMIN (`apps/admin`) e as páginas públicas de agendamento por barbearia (`apps/web`, P-14).
**Adiado:** site de vendas da plataforma (apresentação, planos). A página de assinatura (P-03: venda fora do app) precisa existir antes da fase de cobrança.
**Consequência:** cookies de sessão no web exigem app e API no mesmo site (`painel.` e `api.` sob o mesmo domínio, P-15); em desenvolvimento, `localhost` em portas diferentes já é o mesmo site.

### ADR-031 — E-mail: Resend por HTTP, via outbox, com idempotência
**Status:** Aprovada (Fase 1, entrega 2)
**Decisão:** a API nunca envia e-mail: grava `email.send` no outbox (inclusive nos callbacks do Better Auth). O worker entrega à fila `email` e chama `POST https://api.resend.com/emails` com `Idempotency-Key = outbox-<id do evento>`, para que retentativas não dupliquem mensagens. Sem SDK (uma chamada HTTP). 4xx = falha permanente (descarta e registra); 429/5xx = temporária (backoff exponencial, até 6 tentativas). Sem `RESEND_API_KEY`, o worker só registra o e-mail no log (proibido em produção).
**Domínio de testes:** `clashdata.pro` (P-15).

### ADR-032 — pg-boss instalado pelo migrator; worker sem DDL
**Status:** Aprovada (Fase 1, entrega 2)
**Decisão:** `pnpm db:migrate` instala/atualiza o schema `pgboss`, cria as filas declaradas em `infra/queue/queues.ts` e concede ao `barber_worker` apenas DML. O worker roda com `migrate: false`, `createSchema: false`, `reindex: false`. O relay cria o job **na mesma transação** que marca o evento do outbox como despachado (`boss.send` com a conexão do relay), garantindo exatamente um job por evento.

### ADR-033 — Imagem única executada com tsx
**Status:** Aprovada (Fase 1, entrega 2)
**Decisão:** a imagem roda TypeScript com `tsx` (sem etapa de compilação), porque `@barber/shared` é consumido como fonte TS pela API e pelos apps. Custo: ~1 s a mais na inicialização. Rever se o tempo de boot ou o tamanho da imagem incomodarem (compilar com `tsc` para `dist/`).

### ADR-028 — Sem Redis: fila e tarefas agendadas no PostgreSQL (pg-boss)
**Status:** Aprovada (revisão 3, 2026-12-05)
**Decisão:** remover Redis e BullMQ. O outbox continua (`outbox_events` gravado na transação de negócio); o worker lê eventos pendentes com `FOR UPDATE SKIP LOCKED` e os entrega a filas do **pg-boss** (fila sobre o próprio PostgreSQL, com retentativas, atraso, cron e `singletonKey`). Sessões do Better Auth ficam só no PostgreSQL. Rate limit em memória do processo da API.
**Justificativa:** o volume previsto (dezenas de lembretes por barbearia por dia) é trivial para o PostgreSQL. Um serviço a menos para operar, monitorar e manter em backup, e ~300–500 MB de RAM liberados na VPS (ADR-029). Como fila e dados ficam no mesmo banco, o próprio job pode ser criado na transação de negócio, eliminando a classe de erro "job sem commit".
**Quando rever:** mais de uma instância da API (rate limit compartilhado) ou fila na casa de milhares de jobs por minuto. A troca fica isolada em `infra/queue`.
**Substitui:** ADR-023 (outbox + BullMQ).

### ADR-029 — Hospedagem inicial: VPS única (Hostinger KVM 1) com Docker Compose
**Status:** Aprovada (revisão 3, 2026-12-05)
**Decisão:** produção do MVP numa VPS (1 vCPU, 4 GB RAM, 50 GB disco): Caddy (TLS), `api`, `worker`, PostgreSQL 16 e Next.js em Docker Compose. Regras:
1. **Nenhum build na VPS**: imagens montadas no GitHub Actions e publicadas no GHCR; a VPS só faz `pull`.
2. PostgreSQL ajustado para ~1 GB (`shared_buffers` 256 MB, `max_connections` 40), sem porta pública.
3. **Backup fora da VPS**: WAL-G com arquivamento contínuo de WAL + base backup diário no Cloudflare R2 (PITR real, RPO ≈ 1 min), mais o dump lógico criptografado da ADR-026 e o teste semanal de restauração.
**Gatilhos de mudança:** memória acima de 80% de forma sustentada → upgrade para KVM 2; primeiras barbearias pagantes → avaliar mover o PostgreSQL para serviço gerenciado (troca de `DATABASE_URL`, sem mudança de código).
**Resolve:** P-17.

### ADR-030 — Ordem do produto: SaaS + link próprio primeiro, marketplace por último
**Status:** Aprovada (revisão 3, 2026-12-05)
**Decisão:** o MVP entrega gestão da barbearia, agenda, link público de agendamento (`/barbearia/[slug]`) e o app do cliente. Busca/descoberta de barbearias (marketplace, PostGIS) vai para depois do lançamento. Pagamento no lançamento é **presencial**; pagamento online (PIX/cartão) vem na fase seguinte, mantendo a interface `PaymentGateway` planejada.
**Justificativa:** marketplace sem oferta é uma tela vazia; o que atrai barbearias é a ferramenta de gestão com link próprio. Reduz meses do caminho até o primeiro cliente pagante.
**Consequência:** PostGIS sai da Fase 1 (a coluna `location` e a extensão entram junto com a busca). Enum `appointment_source` mantém `marketplace` para não exigir migration futura.

### ADR-018 — Backend próprio no lugar do Supabase
**Status:** Aprovada (decisão do responsável pelo produto, revisão 2 da Fase 0)
**Decisão:** substituir Supabase por Fastify + TypeScript, PostgreSQL, Drizzle ORM, Better Auth, Redis, BullMQ, Cloudflare R2 e Docker. Expo e Next.js mantidos. Toda comunicação dos apps com o banco passa pela API.
**Consequências:** mais controle (sem dependência de plataforma, regras na API, custos previsíveis); em troca, a equipe passa a operar autenticação, banco, filas, backups, deploy e monitoramento (ARCHITECTURE §16). Requisitos funcionais, regras de negócio e perfis inalterados.

### ADR-019 — Monólito modular com dois processos
**Status:** Proposta
**Decisão:** um único projeto `apps/api` organizado por módulos de domínio, com dois processos do mesmo código/imagem: `api` (HTTP) e `worker` (BullMQ). Módulos se comunicam por serviços públicos (`index.ts`) e eventos do outbox; fronteiras verificadas por lint.
**Alternativas descartadas:** microserviços (complexidade operacional sem benefício no estágio atual); worker dentro do processo HTTP (jobs competiriam com requisições e reinícios do deploy interromperiam jobs).

### ADR-020 — Better Auth apenas para autenticação
**Status:** Proposta
**Decisão:** Better Auth gerencia contas, sessões, OAuth, verificação de e-mail, redefinição de senha e 2FA. Organizações, vínculos, funções e permissões são modelados no domínio, **sem** o plugin `organization`.
**Justificativa:** o domínio exige perfis profissionais (`barbers`), FKs compostas, RLS e permissões configuráveis por organização; acoplar isso ao schema de um plugin de autenticação limitaria o modelo e dificultaria trocar a biblioteca.

### ADR-021 — RLS como defesa adicional, com contexto por transação
**Status:** Proposta
**Decisão:** a API conecta como `barber_app` (`NOBYPASSRLS`); cada operação roda em transação com `app.user_id`, `app.org_id` e `app.scope` definidos via `set_config(..., true)`. Policies garantem isolamento entre organizações, escopo do cliente e leitura pública; a distinção OWNER/MANAGER/BARBER fica na API. O worker usa `barber_worker` (`BYPASSRLS`) com grants mínimos.
**Justificativa:** um esquecimento de filtro na API não vaza dados de outra organização (falha fechada). Variáveis locais à transação são seguras com pool de conexões.
**Custo:** uma transação por operação e disciplina de usar sempre `withDbContext` (garantido por lint/revisão e testes).

### ADR-022 — Drizzle ORM com migrations SQL versionadas
**Status:** Proposta
**Decisão:** schema em TypeScript; `drizzle-kit generate` produz SQL versionado; extensões, papéis, grants, RLS, constraints de exclusão, triggers e PostGIS em migrations SQL customizadas na mesma sequência. `push` proibido fora do ambiente local; migrations aplicadas por job dedicado antes do deploy.

### ADR-023 — Outbox transacional + BullMQ; Redis não é fonte da verdade
**Status:** Substituída por ADR-028
**Decisão:** eventos gravados em `outbox_events` na transação de negócio; relay publica no BullMQ com `jobId` determinístico; handlers idempotentes; jobs de reconciliação recriam lembretes/expirações a partir do PostgreSQL. Redis com `noeviction` e AOF.
**Substitui:** ADR-016 (outbox + pg_cron).

### ADR-024 — Arquivos no Cloudflare R2 com URLs pré-assinadas
**Status:** Proposta
**Decisão:** API S3 do R2; buckets público (CDN), privado e de backups; tabela `files`; chaves geradas pelo servidor; upload direto ao R2 por URL pré-assinada e confirmação na API. MinIO apenas em desenvolvimento local/CI (P-28).
**Justificativa:** o arquivo não passa pela API (menos carga e custo), sem custo de saída no R2, e a autorização continua na API.

### ADR-025 — Idempotência por chave
**Status:** Proposta
**Decisão:** cabeçalho `Idempotency-Key` em operações não idempotentes, persistido em `idempotency_keys` (PostgreSQL, não Redis) na mesma transação; webhooks idempotentes por `unique (provider, provider_event_id)`.

### ADR-026 — Backups em camadas com teste de restauração
**Status:** Proposta
**Decisão:** PITR do PostgreSQL (gerenciado ou pgBackRest) + dump lógico diário criptografado no R2 com retenção e imutabilidade + teste de restauração semanal automatizado. Metas: P-29.

### ADR-027 — Contrato da API
**Status:** Proposta
**Decisão:** REST `/v1`; schemas Zod de `packages/shared` validam entrada e **saída** via `fastify-type-provider-zod`; OpenAPI gerada; `packages/api-client` tipado consumido por mobile, admin e web.
**Alternativa descartada:** tRPC — acopla clientes ao servidor TypeScript e dificulta webhooks/integrações e versionamento públicos.

### ADRs mantidos da revisão 1

| ADR | Decisão | Status |
|---|---|---|
| ADR-001 | Monorepo pnpm workspaces (`apps/api`, `apps/mobile`, `apps/admin`, `apps/web`, `packages/shared`, `packages/api-client`), sem Turborepo inicialmente | Proposta |
| ADR-002 | Um único app mobile com navegação por contexto | Proposta |
| ADR-003 | Multi-tenancy por linha (`organization_id`), FKs compostas — agora com escopo na API + RLS (ADR-021) | Proposta (atualizada) |
| ADR-004 | Funções por relacionamento (`platform_admins`, `organization_members`, `barbers`, `customers`); identidade em `users` do Better Auth | Proposta (atualizada) |
| ADR-005 | Constraint de exclusão `btree_gist` contra sobreposição de agendamentos | Proposta |
| ADR-006 | `timestamptz` + `time` com fuso IANA da organização; `@date-fns/tz` para conversões | Proposta (atualizada) |
| ADR-009 | Abstração `PaymentGateway`, agora em `modules/payments/gateway` | Proposta |
| ADR-011 | Dois apps Next.js: `admin` e `web` | Proposta |
| ADR-012 | Estilização mobile com `StyleSheet` + tokens próprios | Proposta |
| ADR-013 | Zustand apenas para o contexto ativo | Proposta |
| ADR-014 | Funções não vão para token/sessão; lidas do banco por requisição | Proposta |
| ADR-015 | Dinheiro em centavos inteiros | Proposta |

### ADRs substituídos

| ADR | Decisão anterior | Substituído por |
|---|---|---|
| ADR-007 | Lógica de agendamento em PL/pgSQL (RPC) | ADR-019: serviços TypeScript; banco mantém constraints e trigger de transições |
| ADR-008 | Leitura pública por RPC do Supabase | ADR-027 + ADR-021: `/v1/public/*` com schemas de resposta e escopo RLS `public` |
| ADR-010 | Nenhum cliente com service role | ADR-018: apps não têm nenhuma credencial de infraestrutura; só a API acessa o banco |
| ADR-016 | Outbox + pg_cron | ADR-023, depois ADR-028 |
| ADR-023 | Outbox + BullMQ (Redis) | ADR-028: outbox + pg-boss, sem Redis |
| ADR-017 | Testes com pgTAP e Supabase local | ARCHITECTURE §14: Vitest com PostgreSQL/MinIO reais |

---

## Parte 2 — Decisões do responsável pelo produto

🔴 = bloqueia a Fase 1 · 🟡 = necessária antes da fase indicada. Nenhuma decisão bloqueia a Fase 1.

### Aprovadas (2026-12-05)

| ID | Decisão aprovada |
|---|---|
| P-13 | Barbeiro pode existir sem conta (`barbers.user_id` nulo), vinculado ao aceitar convite |
| P-08 | Intervalo opcional depois do atendimento, por serviço (padrão 0, até 2 h); bloqueia a agenda |
| P-16 | Login por e-mail + senha, Google e Apple |
| P-17 | VPS Hostinger única com Docker Compose (ADR-029) |
| P-22 | pt-BR e BRL no lançamento |
| P-24 | O proprietário cadastra a barbearia pelo app, iniciando em trial |
| P-11 (trial) | 14 dias de trial; planos e limites ainda pendentes |
| P-27 | Resend como provedor de e-mail transacional |
| P-10 | Nome e identidade provisórios, sem bloquear o desenvolvimento |
| P-03 | Assinatura vendida fora do app (web); o app não tem tela de compra de plano |

### Pendentes

| ID | Tema | Recomendação | Quando |
|---|---|---|---|
| P-28 | Emulador do R2 em desenvolvimento/CI (**reaberta 2026-12-05**: o MinIO retirou as imagens Docker do Docker Hub e do Quay) | Decidir antes dos uploads da Fase 2. Candidatos: RustFS (compatível com S3, imagem Docker oficial) ou um bucket R2 de desenvolvimento separado (sem emulador, comportamento idêntico ao de produção; CI usaria o emulador). Nada no código depende disso hoje | 🟡 Fase 2 |
| P-33 | Regras de dinheiro do caixa e das comissões | **Implementada como recomendação, aguarda confirmação:** faturamento = valor recebido no caixa (não o preço da agenda); gorjeta é 100% do profissional e fica fora da comissão; desconto reduz a base da comissão; dono e gerente operam o caixa, o barbeiro recebe só os próprios atendimentos. | 🟡 antes das comissões (Fase 5, entrega 3) |
| P-32 | Conta única ou separada entre o app da barbearia e o app do cliente | **Recomendação: conta única** (já é como funciona). A mesma pessoa pode ser dona/barbeiro e cliente de outras barbearias com um só login; o que cada app mostra vem do papel (membro da barbearia ou cliente), não de outra conta. E-mail confirmado é obrigatório nos dois (fora dos testes não dá para desligar). | ✅ aprovada (2026-12-06) |
| P-31 | Política de exclusão de conta (LGPD) | **Implementada como recomendação, aguarda confirmação:** login recente (15 min); bloqueada se o usuário for o único proprietário de uma barbearia; usuário anonimizado; credenciais, sessões e 2FA apagados; registros de cliente nas barbearias perdem nome/contato/notas, mas o histórico de agendamentos fica (sem dados pessoais); perfil profissional fica sem vínculo com a conta. Validar com jurídico antes do lançamento | 🟡 antes do lançamento |
| P-29 | Metas de recuperação (camadas 2 e 3 prontas: dump diário criptografado + teste semanal; PITR com WAL-G no lançamento) | RPO ≤ 5 min (WAL-G entrega ~1 min), RTO ≤ 2 h; retenção PITR 7–14 dias, dumps diários 35 dias, mensais 12 meses. | 🟡 Fase 1 (dev) / Fase 7 |
| P-15 | Domínios (testes: `clashdata.pro`, aprovado 2026-12-05) | Agora necessário para cookies e CORS: `api.<marca>`, `admin.<marca>`, `<marca>` (web pública), `cdn.<marca>` (R2). Em desenvolvimento, `localhost`. | 🟡 Fase 1 (admin) / Fase 3 |
| P-30 | Conta Cloudflare | Necessária para R2 e domínio de CDN; recomendável gerenciar o DNS na Cloudflare. | 🟡 Fase 2 |

### Pendentes (revisão 1)

| ID | Tema | Recomendação | Quando |
|---|---|---|---|
| P-10 | Nome e marca definitivos (cores definidas: ADR-037) | Definir nome/logotipo; aprovar direção visual (ARCHITECTURE §15) | 🟡 antes da Fase 7 |
| P-11 | Planos e limites | **Modelo aprovado (2026-12-06): cobrança por profissional** (valor base + valor por profissional ativo). Valores, limites e o que conta como "profissional ativo" ainda a definir | 🟡 valores pendentes |
| P-19 | Permissões configuráveis | Flags por organização: `managers_can_manage_staff` (**em uso desde a entrega 3, ADR-039**), `barbers_can_manage_own_availability`, `barbers_can_block_time` (entram com os horários) | 🟡 Fase 2 |
| P-09 | Geocodificação e mapas (**parcial, ADR-047:** ponto pelo GPS do dono; busca por raio pronta) | Proprietário confirma o ponto no mapa; geocodificação Google ou Mapbox por custo | 🟡 Marketplace (ADR-030) |
| P-21 | Dados de clientes visíveis ao barbeiro | **Implementada como recomendação (ADR-050), confirmar:** nome, telefone e observações dos clientes com agendamento com ele; números e histórico só dos atendimentos dele; sem e-mail; sem editar | 🟡 confirmar |
| P-23 | OWNER ler auditoria da própria organização | Sim, somente leitura | 🟡 Fase 2 |
| P-14 | Agendamento pela web pública | **Aprovado (ADR-043):** sim, pelo app do cliente em Expo exportado para web | ✅ Fase 3 |
| P-07 | Vários serviços por agendamento | Sim, um profissional, em sequência | 🟡 Fase 4 |
| P-05 | Confirmação automática | **Aprovado (ADR-043):** configurável; padrão automática | ✅ Fase 3 |
| P-06 | Expiração de pendentes de pagamento | 15 minutos (PIX) | 🟡 Fase 4 |
| P-20 | Agendamento manual fora do horário | Só OWNER/MANAGER com confirmação; sobreposição nunca | 🟡 Fase 4 |
| P-04 | Cancelamento e estorno | **Cancelamento aprovado (ADR-043):** janela padrão de 2 h, configurável. Estorno (integral dentro da janela) fica para a Fase 5 | 🟡 Fase 5 (estorno) |
| P-01 | Gateway de pagamento | **Aprovado (2026-12-06): Asaas** — assinaturas com cartão, boleto e Pix (inclusive Pix Automático), webhooks, sandbox e nota fiscal automática. Falta criar a conta (sandbox) | ✅ Fase 4 |
| P-02 | Quem recebe o pagamento do cliente | A barbearia diretamente (subconta/split); validar com contador/jurídico | 🟡 Fase 5 |
| P-12 | Inadimplência | **Implementada como recomendação (ADR-053), confirmar:** 7 dias de carência após o vencimento; depois página fora do ar e painel só leitura (assinatura sempre acessível); dados preservados. Teste grátis vencido sem assinatura: o mesmo | 🟡 confirmar |
| P-18 | Preço/duração por profissional | Pós-MVP | Pós-MVP |
| P-25 | Monitoramento de erros | Sentry (API, worker, apps) | 🟡 Fase 1 (recomendado) / 7 |
| P-26 | E2E mobile | Maestro | 🟡 Fase 7 |
