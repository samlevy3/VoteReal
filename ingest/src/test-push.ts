// Usage: npm run test-push   (GitHub: Actions > "Send a test notification")
// Sends one test to the device that most recently turned notifications on, to prove delivery end to end.
import { SupabaseStore } from './store.ts';
import { pushSender, vapidFromPrivate } from './webpush.ts';

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) {
  console.error('Set SUPABASE_URL and SUPABASE_SECRET_KEY.');
  process.exit(2);
}
const secret = process.env.VAPID_PRIVATE_KEY;
const vapid = secret ? vapidFromPrivate(secret) : null;
const store = new SupabaseStore(url, key);
if (vapid) await store.setConfig('vapid_public_key', vapid.publicKey);
else console.log('VAPID_PRIVATE_KEY is not set, so browsers and Home Screen apps cannot be reached.');

const token = await store.newestDevice();
if (!token) {
  console.log('Setup is saved, but no device has notifications turned on yet. Turn them on in Open Seat > Settings, then run this again.');
  process.exit(vapid ? 0 : 1);
}
const send = pushSender({ webKeys: (e) => store.webPushKeys(e), vapid, expoToken: process.env.EXPO_ACCESS_TOKEN });
const r = await send([{ to: token, title: 'Open Seat notifications work', body: "This is a test. You'll hear from us when your council does something you follow.", data: { screen: 'vote' } }]);
await store.deleteTokens(r.deadTokens);
console.log(r.sent ? 'Sent. It should arrive within a minute.' : 'Not delivered (see above). Turn notifications off and on again in Settings, then retry.');
process.exit(r.sent ? 0 : 1);
