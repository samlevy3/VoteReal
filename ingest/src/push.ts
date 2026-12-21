// Expo push service: https://docs.expo.dev/push-notifications/sending-notifications/
import type { Fetch } from './http.ts';

export interface PushMessage {
  to: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
}

export interface PushResult {
  sent: number;
  /** Tokens Expo says are no longer valid; delete them. */
  deadTokens: string[];
}

export async function sendPush(messages: PushMessage[], opts: { fetch?: Fetch; accessToken?: string } = {}): Promise<PushResult> {
  const f = opts.fetch ?? fetch;
  const result: PushResult = { sent: 0, deadTokens: [] };
  for (let i = 0; i < messages.length; i += 100) {
    const batch = messages.slice(i, i + 100).map((m) => ({ sound: 'default', ...m }));
    const res = await f('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(opts.accessToken ? { Authorization: `Bearer ${opts.accessToken}` } : {}),
      },
      body: JSON.stringify(batch),
    });
    if (!res.ok) throw new Error(`Expo push failed: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
    const json = (await res.json()) as { data: { status: string; details?: { error?: string } }[] };
    json.data.forEach((ticket, idx) => {
      if (ticket.status === 'ok') result.sent++;
      else if (ticket.details?.error === 'DeviceNotRegistered') result.deadTokens.push(batch[idx]!.to);
    });
  }
  return result;
}
