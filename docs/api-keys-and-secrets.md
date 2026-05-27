# API Keys And Secrets

This guide documents the credentials and secrets required to run the WhatsApp notifications contract locally in `mimo-standalone`, where to obtain them, and which env vars they map to.

It covers:

- Google OAuth for browser login via Better Auth
- Better Auth application secret
- Evolution GO credentials for WhatsApp delivery
- Webhook signature secret
- Postgres connection string used by the standalone backend

## 1. Required values

For the current standalone, these are the important env vars:

| Env var | Required | Purpose | Where it is used |
| --- | --- | --- | --- |
| `GOOGLE_CLIENT_ID` | yes for Google login | OAuth client ID | Better Auth Google provider |
| `GOOGLE_CLIENT_SECRET` | yes for Google login | OAuth client secret | Better Auth Google provider |
| `BETTER_AUTH_SECRET` | yes | Signs Better Auth cookies/tokens | Backend auth |
| `EVOLUTION_API_KEY` | yes for sending WhatsApp | Instance token used in `apikey` header | Evolution GO `/send/text` |
| `WHATSAPP_WEBHOOK_SECRET` | yes | HMAC secret for `X-Mimo-Signature` | `/webhooks/whatsapp` |
| `MEDIASOUP_DATABASE_URL` | yes in Docker | Postgres connection string for backend data and Better Auth tables | `mediasoup` container |
| `ROLE_OVERRIDES_BY_EMAIL` | optional | Gives a Google-authenticated local user a sender role like `superuser` | Local operator testing |

Related but not secrets:

| Env var | Purpose |
| --- | --- |
| `BETTER_AUTH_URL` | Backend public base URL |
| `FRONTEND_URL` | Frontend origin for trusted origins and OAuth |
| `CORS_ORIGIN` | Allowed browser origin |
| `EVOLUTION_API_URL` | Base URL of Evolution GO |
| `EVOLUTION_INSTANCE` | Operational label for the expected WhatsApp instance |

## 2. Where to set them

For the Docker-based local stack, use the project root `.env`.

Example:

```env
FRONTEND_URL=http://localhost:3000
CORS_ORIGIN=http://localhost:3000
BETTER_AUTH_URL=http://localhost:3001

GOOGLE_CLIENT_ID=your-google-client-id
GOOGLE_CLIENT_SECRET=your-google-client-secret
BETTER_AUTH_SECRET=replace-with-a-random-secret

EVOLUTION_API_URL=http://localhost:8080
EVOLUTION_API_KEY=replace-with-your-instance-token
EVOLUTION_INSTANCE=default
WHATSAPP_WEBHOOK_SECRET=replace-with-another-random-secret

MEDIASOUP_DATABASE_URL=postgresql://postgres:postgres@evolution-postgres:5432/mimo_app?sslmode=disable
ROLE_OVERRIDES_BY_EMAIL=you@example.com:superuser
```

## 3. Google OAuth

The standalone login flow uses Better Auth with Google OAuth. That requires a Google OAuth web client.

### What you need

- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`

### How to create it

1. Open the Google Cloud Console.
2. Select or create a project.
3. Go to `Google Auth Platform > Clients` or `APIs & Services > Credentials`.
4. Create an OAuth client ID.
5. Choose `Web application`.
6. Add the local browser origin:
   - `http://localhost:3000`
7. Add the local redirect URI:
   - `http://localhost:3001/api/auth/callback/google`
8. Save the client and copy:
   - client ID
   - client secret

### Local mapping

```env
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
```

### Common failure mode

If Google returns `redirect_uri_mismatch`, check:

- `BETTER_AUTH_URL`
- authorized JavaScript origin
- authorized redirect URI

They must match exactly.

## 4. Better Auth secret

Better Auth needs an application secret for signing and verifying auth state.

### What you need

- `BETTER_AUTH_SECRET`

### How to generate it

Use one of:

```bash
npx auth secret
```

or

```bash
openssl rand -base64 32
```

Use a random value with at least 32 characters. The backend will warn if the secret is too short or too predictable.

### Local mapping

```env
BETTER_AUTH_SECRET=...
```

## 5. Evolution GO credentials

The standalone sends WhatsApp messages through Evolution GO.

### What you need

- `EVOLUTION_API_URL`
- `EVOLUTION_API_KEY`
- `EVOLUTION_INSTANCE`

### Important distinction

Evolution GO uses two different key types:

- `Global API Key (Admin)`: used for administrative operations like creating instances
- `Instance Token`: used for instance-scoped operations like `POST /send/text`

For this project, `EVOLUTION_API_KEY` must be the instance token, not the global admin key.

### Local mapping

```env
EVOLUTION_API_URL=http://localhost:8080
EVOLUTION_API_KEY=instance-token-here
EVOLUTION_INSTANCE=default
```

### If you already have a connected instance

Use that instance's token directly as `EVOLUTION_API_KEY`.

### If you need to create an instance first

Use the Evolution GO admin key to create the instance, and define the instance token you want to use later for sending.

Example:

```bash
curl -X POST http://localhost:8080/instance/create \
  -H "Content-Type: application/json" \
  -H "apikey: YOUR_GLOBAL_API_KEY" \
  -d '{
    "name": "default",
    "token": "YOUR_INSTANCE_TOKEN"
  }'
```

After that, connect/configure the instance in Evolution GO as required by your setup. The token you set in `"token"` is the value you must place in:

```env
EVOLUTION_API_KEY=YOUR_INSTANCE_TOKEN
```

### Quick send test

Before testing through MIMO, validate Evolution directly:

```bash
curl -X POST http://localhost:8080/send/text \
  -H "Content-Type: application/json" \
  -H "apikey: YOUR_INSTANCE_TOKEN" \
  -d '{
    "number": "5511999999999",
    "text": "Teste direto do Evolution GO"
  }'
```

If this fails, the problem is in Evolution credentials, instance state, or WhatsApp number handling, not in the MIMO backend.

## 6. Webhook signing secret

The project contract requires incoming provider callbacks to be signed with HMAC SHA-256 in `X-Mimo-Signature`.

### What you need

- `WHATSAPP_WEBHOOK_SECRET`

### How to generate it

Use any random secret generator, for example:

```bash
openssl rand -hex 32
```

### Local mapping

```env
WHATSAPP_WEBHOOK_SECRET=...
```

### Replay test

```bash
payload='{"provider_message_id":"wamid.test","status":"read","timestamp":"2026-05-27T17:00:00Z"}'
signature=$(printf '%s' "$payload" | openssl dgst -sha256 -hmac 'YOUR_WEBHOOK_SECRET' -hex | sed 's/^.* //')

curl -X POST http://localhost:3001/webhooks/whatsapp \
  -H "Content-Type: application/json" \
  -H "X-Mimo-Signature: sha256=$signature" \
  --data "$payload"
```

## 7. Postgres connection string

The standalone backend now uses Postgres for:

- Better Auth tables
- local users / meeting / notification / webhook data

### What you need

- `MEDIASOUP_DATABASE_URL`

### Docker local value

When using the project `docker compose`, the backend container must connect to the Postgres service hostname, not `localhost`.

Use:

```env
MEDIASOUP_DATABASE_URL=postgresql://postgres:postgres@evolution-postgres:5432/mimo_app?sslmode=disable
```

Do not use `localhost` inside the container for this variable.

## 8. Minimal local setup checklist

1. Create the Google OAuth web client.
2. Generate `BETTER_AUTH_SECRET`.
3. Generate `WHATSAPP_WEBHOOK_SECRET`.
4. Create or obtain an Evolution GO instance token.
5. Put all values in the root `.env`.
6. Start the stack:

```bash
sudo docker compose down -v
sudo docker compose up -d --build
```

7. Validate services:

```bash
curl -i http://localhost:3001/health
curl -i http://localhost:8080/server/ok
```

8. Validate session:

```bash
curl -i -H 'Origin: http://localhost:3000' http://localhost:3001/api/v1/session
```

9. Validate Evolution with a direct send test before using the MIMO sandbox.

## 9. Common mistakes

- Using the Evolution global admin key in `EVOLUTION_API_KEY` instead of the instance token
- Using `localhost` in `MEDIASOUP_DATABASE_URL` inside Docker
- Missing Google redirect URI `http://localhost:3001/api/auth/callback/google`
- Using `ROLE_OVERRIDES_BY_EMAIL=superuser` instead of `email@domain:superuser`
- Using a weak `BETTER_AUTH_SECRET`
- Expecting browser login to work after changing envs without recreating the backend container

## 10. References

- Google OAuth client creation:
  - https://developers.google.com/workspace/guides/create-credentials
  - https://support.google.com/cloud/answer/6158849
- Evolution GO authentication and instance token usage:
  - https://github.com/evolutionapi/evolution-go/blob/main/docs/wiki/conceitos-core/authentication.md
  - https://context7.com/evolutionapi/evolution-go/llms.txt
