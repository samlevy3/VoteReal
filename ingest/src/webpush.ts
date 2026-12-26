// Web push: notifications to browsers and Home Screen web apps, including iPhone (iOS 16.4+).
// Messages use the Declarative Web Push shape (https://webkit.org/blog/16535/meet-declarative-web-push/),
// which Safari can show by itself; app/public/sw.js reads the same shape in other browsers.
import { createECDH } from 'node:crypto';
import * as webpush from 'web-push';
import { sendPush, type PushMessage, type PushResult } from './push.ts';

export const SITE_URL = 'https://votereal.heysamlevy.com';

export interface WebKeys {
  p256dh: string;
  auth: string;
}
export interface Vapid {
  publicKey: string;
  privateKey: string;
}

/** The server key is any 32 random bytes (`openssl rand -base64 32`); the public half is derived from it. */
export function vapidFromPrivate(secret: string): Vapid {
  const raw = Buffer.from(secret.trim().replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  if (raw.length !== 32) throw new Error('VAPID_PRIVATE_KEY must be 32 bytes of base64 (openssl rand -base64 32)');
  const ecdh = createECDH('prime256v1');
  ecdh.setPrivateKey(raw);
  return { publicKey: ecdh.getPublicKey().toString('base64url'), privateKey: raw.toString('base64url') };
}

const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/];

/** Endpoints come from users' browsers, so only ever call the browser makers' push services. */
export function isPushEndpoint(token: string): boolean {
  try {
    const u = new URL(token);
    return u.protocol === 'https:' && !u.port && !u.username && PUSH_HOSTS.some((h) => h.test(u.hostname));
  } catch {
    return false;
  }
}

export const isWebToken = (token: string) => token.startsWith('https://');

export function targetPath(data: Record<string, unknown> | undefined): string {
  if (typeof data?.billId === 'string') return `/bill/${encodeURIComponent(data.billId)}`;
  if (data?.screen === 'history') return '/history';
  return typeof data?.city === 'string' ? `/?city=${encodeURIComponent(data.city)}` : '/';
}

const clip = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`);

export function webPayload(m: PushMessage, site = SITE_URL): string {
  return JSON.stringify({
    web_push: 8030,
    notification: { title: clip(m.title, 120), body: clip(m.body, 300), navigate: `${site}${targetPath(m.data)}`, lang: 'en-US' },
  });
}

type Send = (sub: { endpoint: string; keys: WebKeys }, payload: string, vapid: Vapid) => Promise<unknown>;

const deliver: Send = (sub, payload, vapid) =>
  webpush.sendNotification(sub, payload, {
    vapidDetails: { subject: SITE_URL, ...vapid },
    TTL: 2 * 86_400, // give up after two days: the news is stale by then
    urgency: 'normal',
    timeout: 15_000,
  });

export async function sendWebPush(
  messages: PushMessage[],
  o: { vapid: Vapid; keys: Map<string, WebKeys>; send?: Send; log?: (m: string) => void },
): Promise<PushResult> {
  const send = o.send ?? deliver;
  const result: PushResult = { sent: 0, deadTokens: [] };
  const errors = new Map<string, number>();
  for (let i = 0; i < messages.length; i += 20) {
    await Promise.all(
      messages.slice(i, i + 20).map(async (m) => {
        const keys = o.keys.get(m.to);
        if (!keys || !isPushEndpoint(m.to)) return;
        try {
          await send({ endpoint: m.to, keys }, webPayload(m), o.vapid);
          result.sent++;
        } catch (err) {
          const status = (err as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) result.deadTokens.push(m.to); // unsubscribed or app removed
          else {
            // Never log the endpoint: anyone holding it could be able to reach that device.
            const why = status ? `HTTP ${status}` : ((err as { code?: string }).code ?? 'network error');
            errors.set(why, (errors.get(why) ?? 0) + 1);
          }
        }
      }),
    );
  }
  for (const [why, n] of errors) (o.log ?? console.log)(`[web push] ${n} not delivered: ${why}`);
  return result;
}

/** One sender for both kinds of device: native apps through Expo, browsers through web push. */
export function pushSender(o: {
  webKeys: (endpoints: string[]) => Promise<Map<string, WebKeys>>;
  vapid?: Vapid | null;
  expoToken?: string;
  native?: typeof sendPush;
  send?: Send;
  log?: (m: string) => void;
}): (messages: PushMessage[]) => Promise<PushResult> {
  const log = o.log ?? console.log;
  return async (messages) => {
    const total: PushResult = { sent: 0, deadTokens: [] };
    const add = (r: PushResult) => {
      total.sent += r.sent;
      total.deadTokens.push(...r.deadTokens);
    };
    const web = messages.filter((m) => isWebToken(m.to));
    const native = messages.filter((m) => !isWebToken(m.to));
    // One kind failing must not stop the other.
    if (native.length) {
      try {
        add(await (o.native ?? sendPush)(native, { accessToken: o.expoToken }));
      } catch (err) {
        log(`push failed: ${(err as Error).message}`);
      }
    }
    if (web.length && !o.vapid) log(`[web push] ${web.length} skipped: VAPID_PRIVATE_KEY not set`);
    if (web.length && o.vapid) {
      try {
        add(await sendWebPush(web, { vapid: o.vapid, keys: await o.webKeys(web.map((m) => m.to)), send: o.send, log }));
      } catch (err) {
        log(`[web push] failed: ${(err as Error).message}`);
      }
    }
    return total;
  };
}
