# VoteReal

Vote on the same bills as your city council, then see who voted like you.

VoteReal covers **Seattle**, **Washington, DC** and **San Francisco**. Every bill is shown in the city's own words, with no AI summaries, and links to the official record. You can vote on:

- **Upcoming bills** before the council does. You get a notification when it decides.
- **Recently decided bills**, with the result hidden until you've voted.

Over time, the **Council** tab shows how often each member votes the way you would.

## How it fits together

```
 Seattle Legistar ─┐
 SF Legistar ──────┼─► ingest/ (GitHub Action, twice daily) ─► Supabase Postgres ◄─► app/ (Expo: iOS, Android, web)
 DC Council LIMS ──┘          └─► Expo push notifications
```

| Folder | What it is |
| --- | --- |
| `app/` | Expo (SDK 58) app with Expo Router and TypeScript. Talks to Supabase directly; row-level security keeps each user's votes private. |
| `ingest/` | Node/TypeScript job that pulls bills and roll calls, normalizes them, writes to Supabase and sends push notifications. |
| `supabase/` | Database migrations (schema, RLS, alignment function) and local config. |
| `.github/workflows/` | `ingest.yml` (scheduled ingest), `ci.yml` (typecheck, lint, tests). |

### Data sources

| City | Source | Key needed? | Bills included |
| --- | --- | --- | --- |
| Seattle | [Legistar Web API](https://webapi.legistar.com/Home/Examples) (`seattle`) | No | Council Bills, Resolutions |
| San Francisco | Legistar Web API (`sfgov`) | No | Ordinances, Resolutions |
| DC | [DC Council LIMS API](https://lims.dccouncil.gov) (`/api/v2/PublicData`) | **Yes**: request one from the DC Council | Bills |

Ceremonial items such as commendations and proclamations are filtered out. A bill counts as **decided** once the full body takes a final roll call: not a committee vote, a first reading or an amendment. To add a Legistar city, add one entry to `ingest/src/cities.ts` and one row to the jurisdictions migration.

## Setup

### 1. Supabase

1. Create a project at [supabase.com](https://supabase.com).
2. Apply the schema: `npx supabase link --project-ref <ref>` then `npx supabase db push`.
3. In **Authentication → Sign In / Providers**, turn on **Allow anonymous sign-ins**. ("Get started" works without an email.)
4. In **Authentication → Emails**, edit the **Magic Link** and **Change Email Address** templates to include `{{ .Token }}`, because the app signs in with 6-digit codes. `supabase/templates/code.html` has a ready-made template.

### 2. Load data

```bash
cd ingest
npm install
export SUPABASE_URL=https://<ref>.supabase.co
export SUPABASE_SECRET_KEY=<secret or service_role key>   # Project Settings → API keys
export DC_LIMS_API_KEY=<key>                              # optional; DC is skipped without it
npm run ingest -- --no-notify          # first run backfills ~120 days
npm run ingest -- seattle              # or just one city
```

Then add the same values as **repository secrets** (`SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `DC_LIMS_API_KEY`, and optionally `EXPO_ACCESS_TOKEN`) so `ingest.yml` can run on its schedule. You can also start a run by hand from the Actions tab.

### 3. App

Requires Node 22 or newer (`nvm use` picks it up from `.nvmrc`).

```bash
cd app
npm install
cp .env.example .env   # fill in EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY
npx expo start
```

Push notifications need a development build, not Expo Go, plus an EAS project ID:

```bash
npx eas-cli@latest init                       # writes extra.eas.projectId into app.json
npx eas-cli@latest build --profile development
```

## Tests

```bash
cd ingest && npm test        # adapters, pipeline, and the real migrations + RLS on in-process Postgres
cd app && npx tsc --noEmit && npx expo lint
```

The adapter tests use recorded example responses. Run `npm run ingest` against a real project to confirm the live APIs match.

## Branches

`v2` is a clean rewrite with no shared history with `main`. The 2023 code lives on `main` and contains a leaked OpenAI key, so revoke that key. To retire the old code once you're happy with v2:

1. On GitHub: **Settings → General → Default branch**, switch to `v2`.
2. Delete `main`: `git push origin --delete main`. Optionally rename `v2` to `main` afterwards.

Deleting `main` removes the old commits from the branch list, but GitHub can keep cached copies for a while. That's why revoking the key is the step that actually matters.

## License

MIT. See [LICENSE](LICENSE).
