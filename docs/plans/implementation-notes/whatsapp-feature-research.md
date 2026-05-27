# WhatsApp Feature Research

Data: 2026-05-26

## Objetivo

Registrar a pesquisa de documentação consultada via MCP Context7 para:

- `better-auth`: integração com Express, Google provider, sessão/getSession e variáveis relevantes.
- `Evolution Go`: autenticação, envio de mensagem de texto e campos relevantes de webhook/status.

O foco deste documento é orientar a implementação do Lote A no repositório `mimo-standalone` sem alterar decisões já fixadas no plano principal.

## Recursos consultados

### better-auth

Library ID usada no Context7: `/better-auth/better-auth`

Consultas e fontes retornadas:

1. `docs/content/docs/integrations/express.mdx`
   - Montagem do handler em Express com `toNodeHandler(auth)`.
   - Exemplo de rota `app.all("/api/auth/*", toNodeHandler(auth))` para Express 4.
   - Observação importante: não montar `express.json()` antes do handler do Better Auth.
2. `docs/content/docs/authentication/google.mdx`
   - Configuração de `socialProviders.google`.
   - Uso de `baseURL: process.env.BETTER_AUTH_URL`.
   - Uso de `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET`.
3. `docs/content/docs/reference/security.mdx`
   - Uso de `trustedOrigins` com URLs exatas.
4. `docs/content/docs/reference/faq.mdx`
   - Recuperação de sessão server-side com `auth.api.getSession({ headers })`.
5. `docs/content/docs/basic-usage.mdx`
   - Reforço de que `auth.api.getSession` depende dos headers reais da request.
6. `docs/content/docs/installation.mdx`
   - Exemplo adicional de integração com Express e ordem do middleware.

### Evolution Go

Library ID usada no Context7: `/evolutionapi/evolution-go`

Consultas e fontes retornadas:

1. `docs/wiki/conceitos-core/authentication.md`
   - Modelo de autenticação por API key via header `apikey`.
   - Distinção entre `Global API Key (Admin)` e `Instance Token`.
2. `llms.txt` do pacote no Context7
   - `POST /send/text`
   - Exemplo de payload para envio de texto.
   - Exemplo de resposta com `data.Info.ID`, `Timestamp` e `Type`.
   - Configuração de webhook global por `WEBHOOK_URL`.
   - Configuração por instância via `POST /instance/connect`.
   - Exemplo de payload de webhook com `event`, `instance` e `data.key.id`.
3. `docs/wiki/recursos-avancados/events-system.md`
   - Estrutura geral de eventos webhook.
   - Exemplo de evento `MESSAGE` com `data.key.remoteJid`, `data.key.id`, `messageTimestamp` e `pushName`.
4. `README.md`
   - Confirmação de que o projeto expõe eventos em tempo real por webhook/WebSocket/AMQP/NATS.

## Decisões técnicas para este repositório

### 1. better-auth ficará no `mediasoup-server`

O servidor existente já é Express 4. A integração documentada do Better Auth é compatível com esse cenário e não exige novo backend. A decisão é manter:

- rotas de autenticação em `/api/auth/*`
- backend principal no `mediasoup-server`
- endpoint interno adicional `/api/v1/session` para consumo do frontend

### 2. Ordem de middleware é obrigatória

Pela documentação do Better Auth, `express.json()` não deve ser aplicado antes do handler de auth. Para este repositório:

- `app.all("/api/auth/*", toNodeHandler(auth))` deve ser montado antes de `express.json()`
- o parse JSON global deve ocorrer depois disso, ou ser limitado a rotas que não passem pelo Better Auth

### 3. Login será Google-only

O plano do projeto já fixa isso, e a documentação confirma configuração simples por `socialProviders.google`. Portanto:

- nenhum provider adicional será habilitado no Lote A
- não haverá email/senha, magic link ou credenciais locais de login

### 4. Sessão server-side será lida com `auth.api.getSession`

Para Express, a forma documentada é:

- converter headers Node com `fromNodeHeaders(req.headers)`
- chamar `auth.api.getSession({ headers })`

Isso será usado no endpoint `/api/v1/session` e no middleware `requireSession`.

### 5. Origins confiáveis serão explícitos

A documentação pede URLs exatas em `trustedOrigins`. Para este repositório:

- `FRONTEND_URL` entra em `trustedOrigins`
- localhost de desenvolvimento pode entrar explicitamente apenas em dev
- não haverá curinga

### 6. Evolution Go será encapsulada em adapter isolado

Pelo material consultado, o envio de texto exige apenas endpoint HTTP + header `apikey`. Isso reforça a decisão arquitetural já prevista:

- criar um adapter `EvolutionWhatsAppProvider`
- esconder detalhes de header, URL e normalização de resposta atrás de uma interface `WhatsAppProvider`

### 7. Token por instância será o padrão de envio

A documentação da Evolution Go diferencia chave global e token da instância. Para envio de mensagem:

- o adapter deve usar `Instance Token` no header `apikey`
- a chave global, se existir, não deve ser usada para disparo operacional do dia a dia

### 8. `EVOLUTION_INSTANCE` continua relevante, mas não como path obrigatório do envio

Nas consultas feitas, o endpoint documentado de texto é `POST /send/text` e não inclui o nome da instância na URL. Então, para este repositório:

- `EVOLUTION_API_URL` será tratado como base HTTP do servidor/provider
- `EVOLUTION_API_KEY` será o token da instância usado no header `apikey`
- `EVOLUTION_INSTANCE` será mantido para validação operacional, observabilidade e correlação de webhook com a instância esperada
- o adapter não deve presumir path com instância até que a implementação real instalada no ambiente prove o contrário

## Headers, endpoints e payloads relevantes

### better-auth

#### Montagem em Express

```ts
app.all("/api/auth/*", toNodeHandler(auth));
```

Observação:

- para este repositório atual, isso combina com Express 4

#### Configuração mínima esperada

```ts
betterAuth({
  baseURL: process.env.BETTER_AUTH_URL,
  trustedOrigins: [process.env.FRONTEND_URL],
  socialProviders: {
    google: {
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    },
  },
});
```

#### Sessão server-side

```ts
const session = await auth.api.getSession({
  headers: fromNodeHeaders(req.headers),
});
```

#### Variáveis/env relevantes

- `BETTER_AUTH_URL`: base URL pública usada pelo Better Auth; necessária para evitar `redirect_uri_mismatch` no Google.
- `BETTER_AUTH_SECRET`: segredo da autenticação; deve existir em todos os ambientes.
- `GOOGLE_CLIENT_ID`: client ID OAuth do Google.
- `GOOGLE_CLIENT_SECRET`: client secret OAuth do Google.
- `FRONTEND_URL`: origem confiável usada em `trustedOrigins`.

### Evolution Go

#### Autenticação

Header obrigatório em requests autenticadas:

```http
apikey: <instance-token>
```

Decisão:

- usar token de instância no adapter de envio

#### Envio de mensagem de texto

Endpoint documentado:

```http
POST /send/text
Content-Type: application/json
apikey: <instance-token>
```

Payload documentado:

```json
{
  "number": "5511999999999",
  "text": "Hello! How can I help you today?",
  "delay": 1000
}
```

Campos relevantes para o adapter:

- `number`: destino no formato numérico do WhatsApp
- `text`: conteúdo da mensagem
- `delay`: opcional; no Lote A deve permanecer opcional e com default interno conservador ou ausente

Resposta documentada:

```json
{
  "message": "success",
  "data": {
    "Info": {
      "ID": "3EB0C5A277F7F9B6C599",
      "Timestamp": "2025-01-15T10:30:00Z",
      "Type": "ExtendedTextMessage"
    }
  }
}
```

Mapeamento proposto:

- `data.Info.ID` -> `provider_message_id`
- `data.Info.Timestamp` -> timestamp de aceite do provider
- `data.Info.Type` -> metadado bruto do provider, sem semântica de domínio

#### Webhook

Configuração documentada:

- global via env `WEBHOOK_URL`
- por instância via `POST /instance/connect`

Request documentada para configuração por instância:

```http
POST /instance/connect
apikey: <instance-token>
Content-Type: application/json
```

```json
{
  "webhookUrl": "https://your-server.com/webhook-sales",
  "subscribe": ["MESSAGE", "GROUP", "CALL"]
}
```

Payload genérico documentado de evento:

```json
{
  "event": "MESSAGE",
  "instance": "sales-bot",
  "data": {
    "key": {
      "remoteJid": "5511999999999@s.whatsapp.net",
      "fromMe": false,
      "id": "3EB0C5A277F7F9B6C599"
    },
    "message": {
      "conversation": "Hello! I need help with my order."
    },
    "messageTimestamp": "1699999999",
    "pushName": "John Smith"
  }
}
```

Campos de webhook úteis para este projeto:

- `event`
- `instance`
- `data.key.id`
- `data.key.remoteJid`
- `data.key.fromMe`
- `data.messageTimestamp`
- `data.pushName`

## Mapeamentos e decisões de payload para o Lote A

### better-auth

- O frontend não falará diretamente com Google; falará com Better Auth via `/api/auth/*`.
- O backend exporá `/api/v1/session` como fachada estável para o app React.
- A sessão de domínio do projeto será derivada da sessão do Better Auth e enriquecida com `role` local do usuário.

### Evolution Go

- O provider de envio vai persistir `provider_message_id` a partir de `data.Info.ID`.
- O número de destino do domínio deve ser normalizado previamente para E.164 sem símbolos antes de virar `number` no payload da Evolution.
- `delay` não entra como requisito funcional do contrato; será tratado como opcional.
- O payload bruto de resposta do provider deve ser armazenado para debug/auditoria.

## Limitações assumidas para o Lote A

1. A documentação consultada da Evolution Go, via Context7 em 2026-05-26, não expôs de forma explícita eventos/campos de recibo de `sent`, `delivered`, `read` e `failed` para mensagens de saída.
2. Por isso, o Lote A não deve inventar nomes de campos do provider. O adapter deve:
   - armazenar payload bruto de webhook;
   - correlacionar primariamente por `data.key.id` quando disponível;
   - normalizar status apenas quando houver evidência concreta no payload recebido em runtime ou em documentação adicional futura.
3. Até validação com uma instância real de Evolution Go, o projeto assume que:
   - `POST /send/text` com `apikey` de instância é suficiente para envio;
   - `data.Info.ID` é o identificador mais confiável para correlação inicial;
   - `instance` no webhook deve coincidir com `EVOLUTION_INSTANCE` configurada.
4. O contrato do MIMO exige HMAC em `X-Mimo-Signature`, mas isso é regra interna do projeto, não um campo documentado da Evolution Go consultada aqui. Portanto, o endpoint `/webhooks/whatsapp` do repositório continuará validando a assinatura definida pelo contrato do MIMO independentemente da forma como a Evolution entrega seus eventos nativamente.
5. Como o material consultado mostra `subscribe: ["MESSAGE", "GROUP", "CALL"]`, o Lote A deve tratar webhook inicialmente como canal genérico de eventos e não presumir granularidade de receipts até confirmação prática.

## Conclusão operacional

Para este repositório, a implementação do Lote A pode seguir com baixo risco nestes pontos:

- Better Auth em Express 4 com mount antecipado de `/api/auth/*`
- Google OAuth com `BETTER_AUTH_URL`, `BETTER_AUTH_SECRET`, `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET`
- leitura server-side de sessão com `auth.api.getSession` e headers da request
- Evolution Go usando `POST /send/text` + header `apikey`
- persistência de `provider_message_id` a partir de `data.Info.ID`

O único ponto que permanece intencionalmente aberto é a normalização dos status de entrega/leitura/falha da Evolution Go, porque isso não apareceu de forma prescritiva nas consultas feitas via Context7 e não deve ser inferido sem evidência adicional.
