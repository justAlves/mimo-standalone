# WhatsApp Notifications Runbook

## Scope

For a credential-by-credential setup guide, see [docs/api-keys-and-secrets.md](api-keys-and-secrets.md).

This runbook covers the local setup and validation flow for the WhatsApp notifications feature added to `mimo-standalone`.

Protected frontend pages:

- `/login`
- `/notifications/preferences`
- `/notifications/sandbox`

Relevant backend surfaces:

- `/api/auth/*`
- `/api/v1/session`
- `/api/v1/users/me/notification-preferences`
- `/api/v1/meetings/:id/notifications/whatsapp/:event`
- `/api/v1/meetings/:id/notifications`
- `/webhooks/whatsapp`

## 1. Backend environment

Create `mediasoup-server/.env` from `.env.example`:

```env
PORT=3001
FRONTEND_URL=http://localhost:3000
CORS_ORIGIN=http://localhost:3000
BETTER_AUTH_URL=http://localhost:3001
BETTER_AUTH_SECRET=[REDACTED]
GOOGLE_CLIENT_ID=[REDACTED]
GOOGLE_CLIENT_SECRET=[REDACTED]
DEFAULT_USER_ROLE=collaborator
ROLE_OVERRIDES_BY_EMAIL=[REDACTED]@example.com:superuser
MIMO_DATA_FILE=./data/local-store.json
ALLOW_TEST_AUTH_HEADERS=false
EVOLUTION_API_URL=http://localhost:8080
EVOLUTION_API_KEY=[REDACTED]
EVOLUTION_INSTANCE=default
WHATSAPP_WEBHOOK_SECRET=[REDACTED]
```

Notes:

- `ROLE_OVERRIDES_BY_EMAIL` is optional but strongly recommended for browser demos of the sandbox. Without it, a new Google-authenticated user is created locally as `collaborator`, which can edit preferences but cannot manually dispatch invite/reminder/starting/cancelled events.
- The mapping format is comma-separated: `email1:role1,email2:role2`.
- Keep real credentials out of the repo. Use `[REDACTED]` in copied examples.

## 2. Frontend environment

Create `frontend/.env.local`:

```env
REACT_APP_API_BASE_URL=http://localhost:3001
REACT_APP_AUTH_BASE_URL=http://localhost:3001
REACT_APP_MEDIASOUP_URL=http://localhost:3001
REACT_APP_MEDIAMTX_HLS_URL=http://localhost:8888
REACT_APP_MEDIAMTX_WEBRTC_URL=http://localhost:8889
REACT_APP_MEDIAMTX_API_URL=http://localhost:9997
```

## 3. Google OAuth local setup

Context7 confirmation used for this implementation:

- Better Auth requires `baseURL` to be set to avoid `redirect_uri_mismatch`.
- `trustedOrigins` must include the frontend origin.
- `basePath` is `/api/auth`.

Local Google OAuth checklist:

1. In Google Cloud Console, create or reuse a Web OAuth client.
2. Add `http://localhost:3000` as an authorized JavaScript origin.
3. Based on the configured Better Auth `basePath` (`/api/auth`), the callback path used locally is inferred as `http://localhost:3001/api/auth/callback/google`.
4. Copy the generated client ID and secret into `mediasoup-server/.env`.

## 4. Evolution and webhook setup

Required env vars:

- `EVOLUTION_API_URL`
- `EVOLUTION_API_KEY`
- `EVOLUTION_INSTANCE`
- `WHATSAPP_WEBHOOK_SECRET`

The frontend sandbox uses only the existing backend endpoints. It does not talk to Evolution directly.

Example local webhook replay:

```bash
payload='{"provider_message_id":"wamid.[REDACTED]","status":"read","timestamp":"2026-05-26T18:00:00Z"}'
signature=$(printf '%s' "$payload" | openssl dgst -sha256 -hmac '[REDACTED]' -hex | sed 's/^.* //')

curl -X POST http://localhost:3001/webhooks/whatsapp \
  -H "Content-Type: application/json" \
  -H "X-Mimo-Signature: sha256=$signature" \
  --data "$payload"
```

## 5. Seeds and local test accounts

Seed meeting used by the sandbox:

- `mtg_abc123`
- title: `Standalone Demo Meeting`
- recipients: `usr_surgeon_1`, `usr_proctor_1`, `usr_collab_1`

Seed users already present in the local store bootstrap:

| UID | Role | Email |
|---|---|---|
| `usr_super_1` | `superuser` | `superuser@mimo.local` |
| `usr_hospital_1` | `hospital` | `hospital@mimo.local` |
| `usr_attendant_1` | `attendant` | `attendant@mimo.local` |
| `usr_proctor_1` | `proctor` | `proctor@mimo.local` |
| `usr_surgeon_1` | `surgeon` | `surgeon@mimo.local` |
| `usr_collab_1` | `collaborator` | `collab@mimo.local` |

Browser auth uses Google. The seeds matter because:

- preference defaults come from the bootstrapped local store;
- meeting recipients resolve against these UIDs;
- the superuser panel on `/notifications/preferences` can inspect another seeded UID;
- `ROLE_OVERRIDES_BY_EMAIL` lets your Google account assume one of the sender roles locally.

Optional curl-only bypass for backend-only testing:

```bash
curl http://localhost:3001/api/v1/session \
  -H 'x-test-user-uid: usr_super_1'
```

This requires `ALLOW_TEST_AUTH_HEADERS=true` and is intended for local validation only.

## 6. Run commands

Backend:

```bash
cd mediasoup-server
npm install
npm start
```

Frontend:

```bash
cd frontend
npm install
npm start
```

Tests:

```bash
cd mediasoup-server
npm test

cd ../frontend
npm test -- --watchAll=false
npm run build
```

## 7. Manual validation flow

1. Start backend and frontend.
2. Open `http://localhost:3000/login`.
3. Sign in with Google.
4. Open `/notifications/preferences` and save a valid E.164 number plus event toggles.
5. Open `/notifications/sandbox`.
6. If dispatch is blocked with `403`, add `ROLE_OVERRIDES_BY_EMAIL=[REDACTED]@example.com:superuser` to `mediasoup-server/.env`, restart the backend, and log in again.
7. Trigger `invite`, `reminder`, `starting`, and `cancelled`.
8. Check:
   - recipient summary per dispatch;
   - meeting history cards;
   - backend webhook updates after replaying a signed payload.

## 8. Known limits

- The sandbox uses the seeded meeting `mtg_abc123`; there is no editable meeting CRUD UI in this lot.
- New Google users default to `collaborator` unless you configure `ROLE_OVERRIDES_BY_EMAIL`.
- The frontend tests currently emit React Router v6 future-flag warnings under `react-scripts test`, but the suites pass.
