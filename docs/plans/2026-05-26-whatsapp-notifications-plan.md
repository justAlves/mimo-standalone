# WhatsApp Notifications + Google Auth Implementation Plan

> For Hermes: use the subagent-driven-development skill to execute this plan task-by-task.

Goal: adicionar ao projeto standalone uma API de notificações WhatsApp alinhada ao contrato `MIMO_WhatsApp_Notifications_Contract_PTBR.md`, com autenticação simples via Google usando better-auth e envio de mensagens via Evolution API/GO.

Architecture: o projeto atual não possui backend de domínio nem autenticação; portanto a implementação deve transformar `mediasoup-server` em um backend Express híbrido: ele continua servindo o SFU/health/socket.io e passa a expor `api/v1`, auth Google com better-auth, persistência local leve para usuários/reuniões/notificações e um adapter isolado para Evolution. O frontend React receberá apenas o mínimo necessário para login, sessão e uma página simples de preferências/testes, sem tentar cobrir a UI completa fora do escopo do contrato.

Tech Stack: Express existente, better-auth (Google-only), SQLite local ou arquivo local suportado pelo better-auth, React 18, TypeScript frontend, Node backend, Vitest/Jest/Supertest para backend, Testing Library para frontend, Evolution API/GO para WhatsApp, Codex CLI com MCP Context7 para consulta de documentação.

---

## 0. Estado atual do projeto

- `mediasoup-server` é um servidor Express + Socket.IO sem autenticação e sem rotas de domínio do MIMO.
- `frontend` é um app React sem login, sem sessão e sem integração com um backend de negócio.
- Não há suíte de testes identificada no repositório.
- O contrato PT-BR explicitamente deixa fora do escopo: scheduler, UI completa de preferências, OTP e i18n avançado.
- O usuário pediu explicitamente duas adições fora do README atual:
  1. autenticação simples com Google via better-auth;
  2. envio WhatsApp via Evolution GO.

## 1. Decisões arquiteturais obrigatórias

1. Reusar `mediasoup-server` como backend principal do standalone.
2. Não criar dependência em Firebase/FastAPI; o standalone deve continuar autocontido.
3. Implementar apenas Google OAuth no better-auth.
4. Usar um adapter `EvolutionWhatsAppProvider` isolado atrás de uma interface `WhatsAppProvider`.
5. Persistir localmente usuários, reuniões mockadas, preferências e notificações para permitir histórico, webhook e testes.
6. Manter todos os endpoints do contrato sob `/api/v1`, além de `/api/auth/*` do better-auth e `/webhooks/whatsapp`.
7. Usar guards simples por role no backend (`superuser`, `hospital`, `attendant`, `proctor`, `surgeon`, `collaborator`) armazenadas localmente no perfil do usuário.
8. Tratar reuniões e participantes como dados mockados/seedados, já que o contrato permite mockar funcionalidades adjacentes.

## 2. Estrutura alvo de arquivos

### Backend (`mediasoup-server`)
- Create: `mediasoup-server/src/config/env.js`
- Create: `mediasoup-server/src/config/auth.js`
- Create: `mediasoup-server/src/db/client.js`
- Create: `mediasoup-server/src/db/migrations/` ou bootstrap equivalente do banco local
- Create: `mediasoup-server/src/repositories/usersRepository.js`
- Create: `mediasoup-server/src/repositories/meetingsRepository.js`
- Create: `mediasoup-server/src/repositories/notificationsRepository.js`
- Create: `mediasoup-server/src/repositories/webhookEventsRepository.js`
- Create: `mediasoup-server/src/services/notificationPreferencesService.js`
- Create: `mediasoup-server/src/services/meetingRecipientsService.js`
- Create: `mediasoup-server/src/services/idempotencyService.js`
- Create: `mediasoup-server/src/services/rateLimitService.js`
- Create: `mediasoup-server/src/services/notificationDispatchService.js`
- Create: `mediasoup-server/src/services/notificationHistoryService.js`
- Create: `mediasoup-server/src/services/webhookVerificationService.js`
- Create: `mediasoup-server/src/providers/whatsapp/WhatsAppProvider.js`
- Create: `mediasoup-server/src/providers/whatsapp/EvolutionWhatsAppProvider.js`
- Create: `mediasoup-server/src/routes/authSessionRoutes.js`
- Create: `mediasoup-server/src/routes/notificationPreferencesRoutes.js`
- Create: `mediasoup-server/src/routes/meetingNotificationRoutes.js`
- Create: `mediasoup-server/src/routes/notificationHistoryRoutes.js`
- Create: `mediasoup-server/src/routes/whatsappWebhookRoutes.js`
- Create: `mediasoup-server/src/middleware/requireSession.js`
- Create: `mediasoup-server/src/middleware/requireRole.js`
- Create: `mediasoup-server/src/middleware/errorHandler.js`
- Create: `mediasoup-server/src/lib/httpErrors.js`
- Create: `mediasoup-server/src/lib/e164.js`
- Create: `mediasoup-server/src/lib/clock.js`
- Create: `mediasoup-server/src/seeds/mockUsers.js`
- Create: `mediasoup-server/src/seeds/mockMeetings.js`
- Modify: `mediasoup-server/src/server.js`
- Modify: `mediasoup-server/package.json`
- Create: `mediasoup-server/.env.example`

### Frontend (`frontend`)
- Create: `frontend/src/pages/Login.tsx`
- Create: `frontend/src/pages/NotificationPreferences.tsx`
- Create: `frontend/src/pages/MeetingNotificationsSandbox.tsx`
- Create: `frontend/src/components/auth/AuthGate.tsx`
- Create: `frontend/src/components/auth/UserMenu.tsx`
- Create: `frontend/src/services/authClient.ts`
- Create: `frontend/src/services/notificationApi.ts`
- Create: `frontend/src/hooks/useSession.ts`
- Create: `frontend/src/hooks/useNotificationPreferences.ts`
- Create: `frontend/src/types/notifications.ts`
- Modify: `frontend/src/App.tsx`
- Modify: `frontend/src/components/layout/AppShell.tsx`
- Modify: `frontend/src/config/environment.ts`
- Create: `frontend/.env.example`

### Testes
- Create: `mediasoup-server/tests/auth/session.test.js`
- Create: `mediasoup-server/tests/preferences/notificationPreferences.test.js`
- Create: `mediasoup-server/tests/notifications/manualDispatch.test.js`
- Create: `mediasoup-server/tests/notifications/history.test.js`
- Create: `mediasoup-server/tests/webhooks/whatsappWebhook.test.js`
- Create: `mediasoup-server/tests/providers/evolutionProvider.test.js`
- Create: `frontend/src/pages/__tests__/Login.test.tsx`
- Create: `frontend/src/pages/__tests__/NotificationPreferences.test.tsx`
- Create: `frontend/src/pages/__tests__/MeetingNotificationsSandbox.test.tsx`

---

## 3. Agentes e responsabilidades

### Agente 1 — Dev (executor principal)

Objetivo: implementar a feature ponta a ponta.

Ferramentas: `terminal`, `file`, `browser` se necessário. Deve rodar via Codex CLI em PTY e usar o MCP do Context7 instalado no Codex para consultar documentação oficial do better-auth e Evolution antes de tocar cada área nova.

Responsabilidades:
1. Mapear a documentação atual de better-auth (Google provider, Express integration, session retrieval, trusted origins, schema/store).
2. Mapear a documentação da Evolution API/GO (auth, endpoint de envio, payload de texto, webhook/status, message id).
3. Implementar backend, frontend mínimo e testes.
4. Corrigir tudo que o QA apontar até aprovação.
5. Manter um changelog resumido por task: arquivos tocados, testes adicionados, comandos executados, gaps restantes.

Prompt-base sugerido para o Dev agent:

```text
Você é o agente Dev responsável por implementar a feature WhatsApp Notifications no repositório /home/alves/devvo/mimo/mimo-standalone.

Regras obrigatórias:
- Use Codex CLI com PTY.
- Antes de alterar código relacionado a better-auth ou Evolution, consulte a documentação via MCP Context7 disponível no Codex.
- Siga estritamente o contrato MIMO_WhatsApp_Notifications_Contract_PTBR.md.
- A autenticação deve ser Google-only com better-auth.
- O envio WhatsApp deve usar Evolution GO através de um provider adapter isolado.
- O projeto atual não possui backend de domínio nem auth; você deve estender mediasoup-server para isso sem quebrar as rotas/socket atuais.
- Tudo que estiver fora do escopo do contrato deve ser mockado/local.
- Sempre adicionar ou atualizar testes junto com a implementação.
- Não marque nada como concluído sem rodar testes relevantes.
```

### Agente 2 — QA (revisor ativo)

Objetivo: testar, validar aderência ao contrato e devolver feedback acionável ao Dev.

Ferramentas: `terminal`, `file`, opcionalmente `browser` para smoke test da UI.

Responsabilidades:
1. Rodar testes automatizados após cada bloco entregue pelo Dev.
2. Validar semântica do contrato: roles, respostas HTTP, skips, rate limit, idempotência, webhook HMAC, histórico.
3. Tentar quebrar a implementação com cenários negativos.
4. Devolver ao Dev somente issues reproduzíveis, com passos exatos, evidência e severidade.
5. Revalidar depois de cada correção.

Formato obrigatório do feedback QA → Dev:

```text
[SEVERITY] título curto
Contexto:
Passos para reproduzir:
Resultado atual:
Resultado esperado:
Arquivos prováveis:
Teste sugerido:
```

Prompt-base sugerido para o QA agent:

```text
Você é o agente QA do recurso WhatsApp Notifications no repositório /home/alves/devvo/mimo/mimo-standalone.

Sua função não é consertar diretamente: é provar se a implementação segue o contrato MIMO_WhatsApp_Notifications_Contract_PTBR.md e devolver ao Dev uma lista objetiva do que falta corrigir.

Checklist mínimo:
- login Google e sessão better-auth funcionando;
- preferências de usuário com defaults corretos;
- validação E.164 e reset de whatsapp_phone_verified ao trocar telefone;
- roles por endpoint;
- recipient_uids subset validation com 422;
- skip_reason corretos;
- idempotência 24h por bucket/evento;
- rate limiting 10 mensagens/24h por destinatário;
- webhook HMAC e correlação por provider_message_id;
- transições queued/sent/delivered/read/failed;
- frontend mínimo conseguindo autenticar e consumir endpoints.
```

---

## 4. Fases de execução com gate Dev → QA → Dev

### Fase 1: Bootstrap de backend, auth e persistência local

Objective: criar a base técnica para sessão autenticada e dados persistentes locais.

#### Task 1.1: Levantar docs e registrar decisões

Files:
- Create: `docs/plans/implementation-notes/whatsapp-feature-research.md`

Steps:
1. Dev consulta better-auth no Context7: Express integration, Google provider, session API, env vars necessários.
2. Dev consulta Evolution no Context7: autenticação, endpoint de envio de mensagem de texto, campos de webhook/status.
3. Dev registra no arquivo de research quais endpoints/headers/payloads reais serão usados.
4. QA revisa o arquivo e verifica se ele cobre as partes necessárias do contrato e das libs.

Verification:
- Documento contém links/nomes dos recursos consultados, campos obrigatórios e decisões de mapping.

#### Task 1.2: Instalar dependências backend/frontend

Files:
- Modify: `mediasoup-server/package.json`
- Modify: `frontend/package.json`

Expected dependencies (ajustar à doc real consultada):
- backend: `better-auth`, adapter/store suportado, `better-sqlite3` ou equivalente, `zod`, `supertest`, runner de testes, utilitário de raw body/HMAC.
- frontend: client do better-auth se aplicável, Testing Library/MSW se necessário.

Verification commands:
- `cd mediasoup-server && npm install`
- `cd frontend && npm install`

#### Task 1.3: Configuração de ambiente e banco local

Files:
- Create: `mediasoup-server/src/config/env.js`
- Create: `mediasoup-server/src/db/client.js`
- Create: `mediasoup-server/.env.example`
- Create: `frontend/.env.example`

Requirements:
- Variáveis mínimas: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `EVOLUTION_API_URL`, `EVOLUTION_API_KEY`, `EVOLUTION_INSTANCE`, `WHATSAPP_WEBHOOK_SECRET`, `FRONTEND_URL`.
- Backend sobe com defaults seguros em dev quando possível.
- Persistência local inicializável sem serviços externos adicionais.

QA gate:
- Backend sobe sem quebrar as rotas atuais `/health` e Socket.IO.

#### Task 1.4: better-auth Google-only

Files:
- Create: `mediasoup-server/src/config/auth.js`
- Create: `mediasoup-server/src/routes/authSessionRoutes.js`
- Create: `mediasoup-server/src/middleware/requireSession.js`
- Modify: `mediasoup-server/src/server.js`

Requirements:
- Registrar rotas do better-auth em `/api/auth/*` ou path equivalente documentado.
- Expor endpoint interno simples `/api/v1/session` para o frontend obter usuário, role e estado de login.
- Google como único provider.
- Mapear role default para novos usuários e permitir seed/local override.

Tests:
- sessão não autenticada retorna null/401 conforme contrato interno definido;
- endpoints protegidos rejeitam usuário anônimo.

QA gate:
- login flow e obtenção de sessão documentados e testáveis localmente.

### Fase 2: Modelo local de domínio e preferências

Objective: representar usuários, reuniões e preferências conforme o contrato.

#### Task 2.1: Schema de usuários e reuniões mockadas

Files:
- Create: `mediasoup-server/src/seeds/mockUsers.js`
- Create: `mediasoup-server/src/seeds/mockMeetings.js`
- Create: `mediasoup-server/src/repositories/usersRepository.js`
- Create: `mediasoup-server/src/repositories/meetingsRepository.js`

Requirements:
- Usuário precisa ter: `uid`, `email`, `name`, `role`, `notification_preferences`.
- Reunião precisa armazenar participantes por papel, `updated_at`, `started_at`, status.
- Seeds suficientes para testar cirurgião, proctor, collaborator e roles administrativas.

#### Task 2.2: Validation e defaults de NotificationPreferences

Files:
- Create: `mediasoup-server/src/lib/e164.js`
- Create: `mediasoup-server/src/services/notificationPreferencesService.js`
- Create: `mediasoup-server/src/routes/notificationPreferencesRoutes.js`

Requirements:
- Defaults do contrato: `whatsapp_enabled=false`, `whatsapp_phone_verified=false`, toggles `true`.
- Regex E.164: `^\+[1-9]\d{7,14}$`.
- Troca de telefone reseta `whatsapp_phone_verified=false`.
- Endpoints:
  - `GET /api/v1/users/me/notification-preferences`
  - `PUT /api/v1/users/me/notification-preferences`
  - `GET /api/v1/users/:uid/notification-preferences`
  - `PUT /api/v1/users/:uid/notification-preferences`
- Guards de role para `me` e `superuser`.

Tests:
- defaults corretos;
- enable sem telefone falha com 400 invalid_request;
- telefone inválido falha com 400;
- troca de número reseta verificação.

QA gate:
- payload e responses batem com o schema 6.1.

### Fase 3: Provider Evolution + engine de dispatch

Objective: conseguir disparar mensagens, registrar histórico e aplicar regras do contrato.

#### Task 3.1: Provider interface e adapter Evolution

Files:
- Create: `mediasoup-server/src/providers/whatsapp/WhatsAppProvider.js`
- Create: `mediasoup-server/src/providers/whatsapp/EvolutionWhatsAppProvider.js`
- Create: `mediasoup-server/tests/providers/evolutionProvider.test.js`

Requirements:
- Interface única retorna pelo menos: `providerMessageId`, `acceptedAt`, `rawResponse`.
- Mapear falhas do provedor para `PROVIDER_REJECTED` e `PROVIDER_UNAVAILABLE`.
- Número inválido localmente deve gerar `INVALID_PHONE` antes de chamar provider.
- Deixar o adapter facilmente mockável nos testes.

#### Task 3.2: Persistência de NotificationRecord

Files:
- Create: `mediasoup-server/src/repositories/notificationsRepository.js`
- Create: `mediasoup-server/src/services/notificationHistoryService.js`

Requirements:
- Campos do schema 6.5.
- Status inicial `queued`.
- Snapshot de telefone no envio.
- `provider_message_id` gravado quando provider aceitar.

#### Task 3.3: Resolução de destinatários, idempotência e rate limit

Files:
- Create: `mediasoup-server/src/services/meetingRecipientsService.js`
- Create: `mediasoup-server/src/services/idempotencyService.js`
- Create: `mediasoup-server/src/services/rateLimitService.js`
- Create: `mediasoup-server/src/lib/clock.js`

Requirements:
- `recipient_uids=null` resolve todos os participantes da reunião.
- `recipient_uids` fora da reunião => 422 `recipients_not_on_meeting`.
- Buckets por evento conforme seção 7.3.
- Janela de 24h bloqueia statuses `queued|sent|delivered|read`, mas não `failed`.
- `force=true` ignora idempotência.
- Rate limit: máximo 10 mensagens/24h por destinatário em todos os eventos.

Tests:
- um por bucket/evento;
- força bypass;
- falha não bloqueia retry;
- rate limit falha só no destinatário afetado.

#### Task 3.4: Endpoints de envio manual

Files:
- Create: `mediasoup-server/src/services/notificationDispatchService.js`
- Create: `mediasoup-server/src/routes/meetingNotificationRoutes.js`
- Create: `mediasoup-server/src/middleware/requireRole.js`

Endpoints:
- `POST /api/v1/meetings/:id/notifications/whatsapp/invite`
- `POST /api/v1/meetings/:id/notifications/whatsapp/reminder`
- `POST /api/v1/meetings/:id/notifications/whatsapp/starting`
- `POST /api/v1/meetings/:id/notifications/whatsapp/cancelled`

Requirements:
- resposta `200` com `NotificationDispatchResponse` e lista de resultados por destinatário;
- `triggered_by=manual`, `triggered_by_uid` = caller;
- `skipped` com razões exatas: `whatsapp_disabled`, `event_muted`, `no_phone`, `duplicate_suppressed`;
- `failed` com error codes definidos;
- roles por endpoint exatamente como contrato.

QA gate:
- cenários mistos no mesmo request: queued + skipped + failed.

### Fase 4: Histórico e webhook

Objective: fechar o ciclo de vida da notificação.

#### Task 4.1: Endpoints de leitura de histórico

Files:
- Create: `mediasoup-server/src/routes/notificationHistoryRoutes.js`

Endpoints:
- `GET /api/v1/meetings/:id/notifications`
- `GET /api/v1/notifications/:id`

Requirements:
- filtros por `event_type`, `limit`, `cursor` mínimo se necessário;
- acesso por roles de envio e pelo próprio destinatário;
- resposta compatível com exemplos do contrato.

#### Task 4.2: Webhook HMAC + correlação

Files:
- Create: `mediasoup-server/src/services/webhookVerificationService.js`
- Create: `mediasoup-server/src/routes/whatsappWebhookRoutes.js`
- Create: `mediasoup-server/src/repositories/webhookEventsRepository.js`
- Modify: `mediasoup-server/src/server.js`

Requirements:
- raw body para validar HMAC SHA-256 em `X-Mimo-Signature`.
- `401` só para assinatura inválida.
- `200` para qualquer body válido, inclusive `provider_message_id` desconhecido.
- deduplicação por `(provider_message_id, status)`.
- atualização de status/timestamps: `sent_at`, `delivered_at`, `read_at`, `failed_at`.

Tests:
- assinatura inválida 401;
- desconhecido 200 sem crash;
- repetido idempotente;
- transições válidas persistidas.

QA gate:
- queued vs sent/delivered/read/failed consistente com seção 7.5.

### Fase 5: Frontend mínimo para autenticação e operação manual

Objective: permitir demonstrar a feature localmente sem construir toda a UI fora de escopo.

#### Task 5.1: Configurar cliente de sessão

Files:
- Create: `frontend/src/services/authClient.ts`
- Create: `frontend/src/hooks/useSession.ts`
- Modify: `frontend/src/config/environment.ts`

Requirements:
- URL do backend/api auth configurável.
- Hook que carrega sessão atual e estado de loading.

#### Task 5.2: Login e shell autenticada

Files:
- Create: `frontend/src/pages/Login.tsx`
- Create: `frontend/src/components/auth/AuthGate.tsx`
- Create: `frontend/src/components/auth/UserMenu.tsx`
- Modify: `frontend/src/App.tsx`
- Modify: `frontend/src/components/layout/AppShell.tsx`

Requirements:
- botão “Entrar com Google”.
- rotas protegidas para páginas de notificações.
- menu simples com nome/e-mail/logout.

#### Task 5.3: Preferências e sandbox de notificações

Files:
- Create: `frontend/src/services/notificationApi.ts`
- Create: `frontend/src/hooks/useNotificationPreferences.ts`
- Create: `frontend/src/types/notifications.ts`
- Create: `frontend/src/pages/NotificationPreferences.tsx`
- Create: `frontend/src/pages/MeetingNotificationsSandbox.tsx`
- Modify: `frontend/src/App.tsx`

Requirements:
- página para ler/editar preferências próprias;
- formulário simples para telefone/toggles;
- sandbox para disparo manual dos 4 eventos para uma reunião mockada;
- tela/lista simples de histórico da reunião.

Tests:
- renderização autenticada;
- submit de preferências;
- exibição de erros de validação;
- disparo manual e resumo por destinatário.

QA gate:
- smoke test manual completo no browser.

### Fase 6: Endurecimento final

Objective: preparar merge local com evidência suficiente.

#### Task 6.1: Documentação operacional

Files:
- Modify: `README.md`
- Create: `docs/whatsapp-notifications-runbook.md`

Requirements:
- setup do Google OAuth local;
- env vars do Evolution;
- como rodar backend/frontend/testes;
- exemplos de webhook local e seeds.

#### Task 6.2: Testes finais e relatório

Commands:
- `cd mediasoup-server && npm test`
- `cd frontend && npm test -- --watchAll=false`
- `cd frontend && npm run build`
- `cd mediasoup-server && npm run start` ou script dev equivalente

Deliverables do Dev para o QA:
- resumo dos testes executados;
- limitações conhecidas;
- endpoints disponíveis;
- seeds e contas de teste.

QA final gate:
- APPROVED somente quando contrato + fluxo mínimo demonstrável estiverem validados.

---

## 5. Orquestração prática dos 2 agentes

## Execução por lotes

### Lote A — Dev implementa Fases 1 e 2
QA valida auth + preferências.
Se houver issues, volta para Dev corrigir antes da Fase 3.

### Lote B — Dev implementa Fases 3 e 4
QA valida dispatch, histórico, idempotência, rate limit, webhook.
Se houver issues, volta para Dev.

### Lote C — Dev implementa Fases 5 e 6
QA valida frontend mínimo, runbook e smoke test final.

## Regras de handoff

1. Dev sempre entrega:
   - diff summary;
   - testes adicionados;
   - comandos executados;
   - evidência de consulta Context7 para better-auth/Evolution.
2. QA sempre responde com:
   - `APPROVED` ou `REQUEST_CHANGES`;
   - lista priorizada de bugs;
   - reprodução exata.
3. Nenhum lote avança se houver bug crítico/alto aberto.

---

## 6. Prompt operacional pronto para o Hermes delegar

### Prompt do Dev

```text
Implementar o plano docs/plans/2026-05-26-whatsapp-notifications-plan.md no repositório /home/alves/devvo/mimo/mimo-standalone.

Você deve atuar como Dev executor. Use Codex CLI em PTY para alterar o código e use o MCP Context7 instalado no Codex para consultar a documentação oficial do better-auth e da Evolution antes de cada área nova da implementação.

Restrições:
- seguir o contrato MIMO_WhatsApp_Notifications_Contract_PTBR.md;
- Google-only auth com better-auth;
- provider WhatsApp via Evolution GO;
- reusar mediasoup-server como backend principal;
- mockar o que estiver fora do escopo do contrato;
- criar/rodar testes;
- ao final de cada lote, retornar arquivos alterados, testes executados e pendências.
```

### Prompt do QA

```text
Validar a implementação da feature descrita em docs/plans/2026-05-26-whatsapp-notifications-plan.md no repositório /home/alves/devvo/mimo/mimo-standalone.

Você é o agente QA. Não implemente nada diretamente. Rode testes, leia o contrato MIMO_WhatsApp_Notifications_Contract_PTBR.md e devolva uma lista objetiva do que o Dev precisa corrigir.

Seu output deve ser:
- APPROVED ou REQUEST_CHANGES
- bugs com severidade
- passos de reprodução
- resultado atual vs esperado
- sugestão de teste faltante
```

---

## 7. Riscos já identificados

1. `better-auth` pode exigir ajustes finos de storage/session conforme a versão documentada no Context7; por isso a pesquisa inicial é mandatória.
2. O contrato cita `firebase-id-token` apenas como exemplo legado; aqui isso será substituído por sessão better-auth.
3. A Evolution pode ter payload/status diferentes do contrato; a normalização deve ficar isolada no adapter.
4. O projeto atual não tem suíte de testes pronta; a primeira entrega precisa incluir harness de testes.
5. O backend atual é um arquivo grande (`mediasoup-server/src/server.js`); refatorar por rotas/middlewares cedo evita acoplamento e regressões.

## 8. Critérios de pronto

A feature só está pronta quando:
- login Google com better-auth funciona localmente;
- endpoints do contrato estão implementados e protegidos por role;
- preferências e validação E.164 funcionam;
- dispatch manual retorna queued/skipped/failed por destinatário;
- idempotência e rate limiting estão cobertos por teste;
- webhook HMAC atualiza histórico corretamente;
- frontend mínimo permite autenticar, editar preferências, disparar envios e ver histórico;
- README/runbook explicam como rodar tudo;
- QA retorna APPROVED.
