# Open Seat

Vote on the same bills as your city council, then see who voted like you.

Open Seat covers **Seattle**, **Washington, DC** and **San Francisco**. Every bill is shown in the city's own words, with no AI summaries, and links to the official record. You can vote on:

- **Upcoming bills** before the council does. You get a notification when it decides.
- **Recently decided bills**, with the result hidden until you've voted.

Over time, the **Council** tab shows how often each member votes the way you would.

## How it fits together

```
 Seattle Legistar ─┐
 SF Legistar ──────┼─► ingest/ (GitHub Action, twice daily) ─► Supabase Postgres ◄─► app/ (Expo: iOS, Android, web)
 DC Council LIMS ──┘          └─► Notifications (web push, Expo push)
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

Ceremonial items such as commendations and proclamations are filtered out. A bill counts as **decided** once the full body takes a final roll call: not a committee vote, a first reading or an amendment.


## Web app

Live at **https://votereal.heysamlevy.com/**, served by a Cloudflare Worker (`web/`):

- Static files from the Expo web build, with app routing: every route returns the app with a 200.
- `/bill/<id>` runs the Worker first, which swaps in that bill's title and summary for link previews
  (looked up in Supabase, cached 5 minutes). Previews never reveal a bill's outcome.
- `.github/workflows/deploy-web.yml` builds and deploys on every push to `v2` that touches `app/` or `web/`.

Local check: `cd web && npm run build && npx wrangler dev`.

### Web hosting setup (one time)

1. Cloudflare → My Profile → API Tokens → Create Token → **Edit Cloudflare Workers** template. Account: your
   account. Zone: `heysamlevy.com`. Save it as the GitHub repo secret `CLOUDFLARE_API_TOKEN`.
2. The custom domain is in `web/wrangler.jsonc` (`routes`); each deploy keeps it attached. (Done on 2026-12-24:
   the old GitHub Pages CNAME was deleted and Pages retired.)

## Adding a city

Everything city-specific lives in one entry in `ingest/src/cities.ts`; there are no schema changes. The data job syncs the city's name, districts and seats into the database on every run.

1. **Data source.** For a Legistar city, set `client` (the subdomain of `<client>.legistar.com`), `bodyName` (the full body as Legistar names it) and `matterTypes`. Optionally add `summaryDocPattern` for the attachment holding the city's own plain-language summary. For another system, write an adapter that implements `SourceAdapter` in `ingest/src/types.ts` (see `dclims.ts`).
2. **Districts (optional).** Point `districts.url` at the city's council-district GeoJSON (ArcGIS: `.../query?where=1%3D1&outFields=...&outSR=4326&f=geojson`) and set `idField`, `idPrefix` and `label`. If the layer names each district's representative, set `repNameField` (plus the optional email, phone and URL fields). If it doesn't, fill in `memberDistricts`. Any member without a district is treated as citywide. Leave `districts` out for a body elected entirely citywide.
3. **Routine items (optional).** Add `routinePatterns` for local ceremonial items that the shared rules miss.
4. **Check it.** Run `npm run dry-run -- <city>`, or push and read the "Source check" workflow. It reports bills, votes, districts, which representatives were matched, and upcoming agendas, and warns about anything missing.

These features work automatically for every city: topic tags, official and AI summaries, split-vote focus and feed ranking, "your representatives", contacting reps, vote-coming-up alerts (from first readings, plus agendas where the source has them), community results and topic-level matches.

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

### iPhone app (TestFlight)

Needs a paid Apple Developer account and a free Expo account. From `app/`:

```bash
npx eas-cli@latest login
npx eas-cli@latest init      # links the project and writes its ID into app.json; commit that
npx testflight               # builds in the cloud and uploads to TestFlight
```

Build settings are in `app/eas.json`. Everything in its `env` block is public by design; never put a secret there.
Notifications don't work in Expo Go.

## Notifications

Work in desktop and Android browsers, on iPhone once the site is added to the Home Screen (iOS 16.4+), and in native builds.
People choose what they get in Settings. Alerts go out with the twice-daily ingest and wait for daytime in each city (`timeZone` in `cities.ts`).

One-time setup for the web:

1. Make a key and copy it: `openssl rand -base64 32 | pbcopy`
2. Save it as the repo secret `VAPID_PRIVATE_KEY`. Never commit it. The public half is derived and published for you.
3. Run the "Send a test notification" workflow once. Turn notifications on in Settings, then run it again to get a test on that device.

Changing the key later signs every browser out of notifications until its owner next opens Open Seat.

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

## Google sign-in

Everyone starts with an anonymous account. "Save my votes with Google" (Settings) links a Google login to that
same account, so votes are kept and follow the person to other devices. The buttons stay hidden until
`EXPO_PUBLIC_GOOGLE_AUTH=true`.

1. Google Cloud console: create an OAuth client of type **Web application**.
   - Authorized JavaScript origins: `https://votereal.heysamlevy.com`
   - Authorized redirect URI: `https://oxzbaxrtdiwgpsjxmpxy.supabase.co/auth/v1/callback`
2. Supabase → Authentication → Sign In / Providers → **Google**: enable, paste the client ID and secret.
3. Supabase → Authentication: turn on **manual linking** (needed to attach Google to an anonymous account).
4. Supabase → Authentication → URL Configuration: Site URL `https://votereal.heysamlevy.com`; redirect URLs
   `https://votereal.heysamlevy.com/**`, `http://localhost:8081/**`, `votereal://**`, `exp://**`.
5. Set `EXPO_PUBLIC_GOOGLE_AUTH: 'true'` in `.github/workflows/pages.yml` (and in `app/.env` locally).
