# Open Seat app

Expo SDK 58 · Expo Router · TypeScript · Supabase

```bash
npm install
cp .env.example .env
npx expo start
```

## Layout

| Path | |
| --- | --- |
| `src/app/sign-in.tsx` | "Get started" (anonymous account) or email code sign-in |
| `src/app/(tabs)/index.tsx` | Vote feed: upcoming bills first, then recently decided ones (result hidden until you vote) |
| `src/app/(tabs)/history.tsx` | Your votes, split into waiting and decided |
| `src/app/(tabs)/council.tsx` | How often each member voted like you (`my_alignment` RPC) |
| `src/app/(tabs)/settings.tsx` | City, notifications, add email, sign out, sources |
| `src/app/bill/[id].tsx` | Bill detail, your vote, full roll call, official documents |
| `src/lib/data.ts` | All Supabase queries |
| `src/lib/session.tsx` | Auth session, profile and selected city |
| `src/lib/notifications.ts` | Push token registration and notification tap routing |

Votes on undecided bills can be changed or withdrawn. Once the council decides, the database locks them through row-level security, so your record can't be edited after you see the result.

See `AGENTS.md` for Expo-specific conventions.
