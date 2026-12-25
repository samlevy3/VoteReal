// Web push: desktop and Android browsers, and Open Seat added to an iPhone Home Screen (iOS 16.4+).
// The native apps use notifications.ts. Keep the exports the same.
import type { PushState } from './push-state';
import { supabase } from './supabase';

const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isInstalled = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

let publicKey: Promise<string | null> | undefined;
/** The server's public key, published by the ingest job. Null until notifications are set up. */
function serverKey() {
  publicKey ??= (async () => {
    const { data, error } = await supabase.from('app_config').select('value').eq('key', 'vapid_public_key').maybeSingle();
    if (error || !data) {
      publicKey = undefined; // ask again next time
      return null;
    }
    return data.value as string;
  })();
  return publicKey;
}

const toBytes = (key: string) => {
  const b64 = key.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '=')), (c) => c.charCodeAt(0));
};
const sameKey = (sub: PushSubscription, key: Uint8Array) => {
  const used = sub.options.applicationServerKey;
  return !used || (used.byteLength === key.length && new Uint8Array(used).every((b, i) => b === key[i]));
};

async function currentSubscription() {
  const reg = await navigator.serviceWorker.getRegistration('/');
  return (await reg?.pushManager.getSubscription()) ?? null;
}

export async function getPushState(): Promise<PushState> {
  if (isIOS() && !isInstalled()) return 'needs-install';
  if (!supported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  // Loaded now so that turning on can ask for permission straight away: Safari only allows it right after a tap.
  if (!(await serverKey())) return 'not-configured';
  return Notification.permission === 'granted' && (await currentSubscription()) ? 'on' : 'off';
}

async function save(sub: PushSubscription) {
  const { endpoint, keys } = sub.toJSON();
  const { error } = await supabase.rpc('register_push_device', {
    p_token: endpoint,
    p_platform: 'web',
    p_keys: { p256dh: keys?.p256dh, auth: keys?.auth },
  });
  if (error) throw new Error(error.message);
}

/** prompt: true must be called straight from a tap. prompt: false only refreshes a device that's already on. */
export async function registerForPush(_userId: string, { prompt = true } = {}): Promise<PushState> {
  if (isIOS() && !isInstalled()) return 'needs-install';
  if (!supported()) return 'unsupported';
  if (prompt) {
    if ((await Notification.requestPermission()) !== 'granted') return Notification.permission === 'denied' ? 'denied' : 'off';
  } else if (Notification.permission !== 'granted') {
    return Notification.permission === 'denied' ? 'denied' : 'off';
  }

  let sub = await currentSubscription();
  if (!sub && !prompt) return 'off'; // turned off on this device
  const raw = await serverKey();
  if (!raw) return 'not-configured';
  const key = toBytes(raw);
  if (sub && !sameKey(sub, key)) {
    await sub.unsubscribe(); // the server's key changed, so this one can't receive anything
    sub = null;
  }
  if (!sub) {
    await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    const reg = await navigator.serviceWorker.ready;
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  }
  await save(sub);
  return 'on';
}

/** Stop alerts on this device. */
export async function unregisterPush(): Promise<void> {
  if (!supported()) return;
  const sub = await currentSubscription();
  if (!sub) return;
  await supabase.from('push_tokens').delete().eq('token', sub.endpoint);
  await sub.unsubscribe();
}

/** Taps are handled by public/sw.js, which opens the bill's page. */
export function useNotificationRouting(_enabled: boolean) {}
