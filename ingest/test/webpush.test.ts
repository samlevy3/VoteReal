import { createDecipheriv, createECDH, hkdfSync, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import * as webpush from 'web-push';
import { CITIES } from '../src/cities.ts';
import { isQuiet } from '../src/quiet.ts';
import { isPushEndpoint, pushSender, sendWebPush, vapidFromPrivate, webPayload, targetPath } from '../src/webpush.ts';

const EP = 'https://web.push.apple.com/abc';
const keys = { p256dh: 'p', auth: 'a' };

describe('web push', () => {
  it('derives the same public key web-push would, from plain or URL-safe base64', () => {
    const k = webpush.generateVAPIDKeys();
    const plain = Buffer.from(k.privateKey, 'base64url').toString('base64');
    expect(vapidFromPrivate(` ${plain}\n`)).toEqual(vapidFromPrivate(k.privateKey));
    expect(vapidFromPrivate(k.privateKey).publicKey).toBe(k.publicKey);
    expect(() => vapidFromPrivate('short')).toThrow(/32 bytes/);
  });

  it('only talks to real push services', () => {
    expect(isPushEndpoint(EP)).toBe(true);
    expect(isPushEndpoint('https://wns2-bl2p.notify.windows.com/w/?token=x')).toBe(true);
    for (const bad of ['https://evil.example/', 'https://notpush.apple.com.evil.example/', 'http://web.push.apple.com/x', 'https://web.push.apple.com:8443/x', 'https://web.push.apple.com@evil.example/', 'x'])
      expect(isPushEndpoint(bad)).toBe(false);
  });

  it('builds a message Safari can show on its own, linking to the right page', () => {
    const p = JSON.parse(webPayload({ to: EP, title: 'T', body: 'x'.repeat(900), data: { billId: 'b1' } }));
    expect(p.web_push).toBe(8030);
    expect(p.notification.navigate).toBe('https://votereal.heysamlevy.com/bill/b1');
    expect(p.notification.body.length).toBeLessThanOrEqual(300);
    expect(JSON.parse(webPayload({ to: EP, title: 'T', body: 'b', data: { screen: 'history' } })).notification.navigate).toMatch(/\/history$/);
  });

  it('encrypts so that only the subscribed browser can read it', () => {
    const browser = createECDH('prime256v1');
    browser.generateKeys();
    const auth = randomBytes(16);
    const vapid = vapidFromPrivate(randomBytes(32).toString('base64'));
    const req = webpush.generateRequestDetails(
      { endpoint: EP, keys: { p256dh: browser.getPublicKey().toString('base64url'), auth: auth.toString('base64url') } },
      'hello',
      { vapidDetails: { subject: 'https://votereal.heysamlevy.com', ...vapid } },
    );
    // RFC 8291, from the browser's side.
    const body = req.body as Buffer;
    const salt = body.subarray(0, 16);
    const idlen = body[20]!;
    const serverPub = body.subarray(21, 21 + idlen);
    const ikm = hkdfSync('sha256', browser.computeSecret(serverPub), auth, Buffer.concat([Buffer.from('WebPush: info\0'), browser.getPublicKey(), serverPub]), 32);
    const cek = Buffer.from(hkdfSync('sha256', Buffer.from(ikm), salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
    const nonce = Buffer.from(hkdfSync('sha256', Buffer.from(ikm), salt, Buffer.from('Content-Encoding: nonce\0'), 12));
    const data = body.subarray(21 + idlen);
    const d = createDecipheriv('aes-128-gcm', cek, nonce);
    d.setAuthTag(data.subarray(-16));
    const plain = Buffer.concat([d.update(data.subarray(0, -16)), d.final()]);
    expect(plain.toString().replace(/\x02\0*$/, '')).toBe('hello');
    expect(String(req.headers.Authorization)).toContain(vapid.publicKey);
  });

  it('drops dead subscriptions, keeps ones that failed for now, and never logs the address', async () => {
    const logs: string[] = [];
    const eps = ['ok', 'gone', 'busy'].map((x) => `https://web.push.apple.com/${x}`);
    const r = await sendWebPush(eps.map((to) => ({ to, title: 't', body: 'b' })), {
      vapid: { publicKey: '', privateKey: '' },
      keys: new Map(eps.map((e) => [e, keys])),
      log: (m) => logs.push(m),
      send: async (s) => {
        if (s.endpoint.endsWith('gone')) throw Object.assign(new Error(), { statusCode: 410 });
        if (s.endpoint.endsWith('busy')) throw Object.assign(new Error(s.endpoint), { statusCode: 500 });
      },
    });
    expect(r).toEqual({ sent: 1, deadTokens: [eps[1]] });
    expect(logs).toEqual(['[web push] 1 not delivered: HTTP 500']);
  });

  it('sends to phones through Expo and browsers through web push, each surviving the other failing', async () => {
    const web: string[] = [];
    const send = pushSender({
      vapid: { publicKey: '', privateKey: '' },
      webKeys: async () => new Map([[EP, keys]]),
      native: async () => { throw new Error('Expo down'); },
      send: async (s) => void web.push(s.endpoint),
      log: () => {},
    });
    expect(await send([{ to: 'ExponentPushToken[x]', title: 't', body: 'b' }, { to: EP, title: 't', body: 'b' }])).toEqual({ sent: 1, deadTokens: [] });
    expect(web).toEqual([EP]);
  });
});

describe('quiet hours', () => {
  it('holds alerts at night in each city’s own time', () => {
    const morningRun = new Date('2026-12-25T12:43:00Z'); // 7:43am in DC, 4:43am in Seattle
    expect(isQuiet('America/New_York', morningRun)).toBe(false);
    expect(isQuiet('America/Los_Angeles', morningRun)).toBe(true);
    expect(isQuiet('America/Los_Angeles', new Date('2026-12-25T23:43:00Z'))).toBe(false);
    for (const c of CITIES) expect(() => isQuiet(c.timeZone)).not.toThrow();
  });
});

describe('alerts about several bills', () => {
  it('open the city they are about', () => {
    expect(targetPath({ screen: 'vote', city: 'nyc' })).toBe('/?city=nyc');
    expect(targetPath({ screen: 'vote' })).toBe('/');
  });
});
