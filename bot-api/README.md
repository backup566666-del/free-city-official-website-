# Free City Bot API (Standalone Cloud Run Service)

Standalone backend HTTP service for the Free City Discord bot, backed by Firebase Firestore (`gen-lang-client-0996936501` / `ai-studio-freecityofficial-22368aa9-6f38-41ed-9166-6aaa1378b2ef`) and optional live Discord Bot REST enrichment.

Deploy this folder (`bot-api/`) as its **own separate Google Cloud Run service** — completely separate from the website service.

## Endpoints

- `GET /readyz` — Unauthenticated Cloud Run startup/liveness probe (`{ ok: true }`).
- `GET /health` — Requires `x-api-key` header matching `FREE_CITY_BOT_API_KEY`. Verifies Firestore connectivity and returns `{ ok: true, firestore: { connected: true, ... } }`.
- `GET /api/members/:discordUserId` — Requires `x-api-key`. Reads `botMembers/{discordUserId}` (and fallback `discordConnections`) from Firestore, optionally enriches live guild roles/membership from Discord if `DISCORD_BOT_TOKEN` and `DISCORD_GUILD_ID` are configured, and returns normalized member profile, roles, XP, level, message count, Premium subscription, and AI access.
- `PUT /api/members/:discordUserId` — Requires `x-api-key`. Upserts bot progression/role/subscription data into Firestore `botMembers/{discordUserId}`.

## Deploy as a Separate Google Cloud Run Service

1. Authenticate with Google Cloud CLI and select your Firebase/GCP project (`gen-lang-client-0996936501` gives Cloud Run automatic Firestore ADC access):

```bash
gcloud auth login
gcloud config set project gen-lang-client-0996936501
```

2. Deploy `bot-api/` as a **new standalone Cloud Run service** (`free-city-bot-api`):

```bash
gcloud run deploy free-city-bot-api \
  --source ./bot-api \
  --region europe-west2 \
  --platform managed \
  --allow-unauthenticated \
  --set-env-vars "FIRESTORE_PROJECT_ID=gen-lang-client-0996936501,FIRESTORE_DATABASE_ID=ai-studio-freecityofficial-22368aa9-6f38-41ed-9166-6aaa1378b2ef" \
  --set-env-vars "FREE_CITY_BOT_API_KEY=YOUR_GENERATED_KEY"
```

_(Recommended for production: store `FREE_CITY_BOT_API_KEY`, `DISCORD_BOT_TOKEN`, and any `FIREBASE_SERVICE_ACCOUNT_JSON` in Cloud Secret Manager and attach via `--set-secrets` instead of plain `--set-env-vars`.)_

3. Copy the exact `Service URL` printed by `gcloud run deploy` (for example `https://free-city-bot-api-xxxx-nw.a.run.app`) and paste it into the website's **`FREE_CITY_BOT_API_URL`** server environment variable (without a trailing `/`).

4. Verify `/health` with your key:

```bash
curl -H "x-api-key: YOUR_GENERATED_KEY" "https://YOUR_ACTUAL_CLOUD_RUN_URL/health"
```
