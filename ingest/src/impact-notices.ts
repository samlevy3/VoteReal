// Alerts for people who follow specific groups ("bills affecting renters") instead of every new bill.
// Runs after the AI step, because impacts come from it. Works across all cities in one pass.
import type { PushMessage, PushResult } from './push.ts';
import { IMPACTS, isImpact, type ImpactId } from './taxonomy.ts';

const DAY = 86_400_000;

export interface ImpactBill {
  billId: string;
  jurisdiction: string;
  title: string;
  impacts: string[];
  outcome: string | null;
  introducedOn: string | null;
}

export interface ImpactNoticeStore {
  /** Bills with impacts that haven't been considered for impact alerts yet. */
  pendingImpactNotices(): Promise<ImpactBill[]>;
  /** People in this city with "all new bills" off and at least one group followed. */
  impactFollowers(jurisdiction: string): Promise<{ userId: string; impacts: string[] }[]>;
  tokensForUsers(userIds: string[]): Promise<{ token: string; userId: string }[]>;
  markImpactNotified(billIds: string[]): Promise<void>;
  deleteTokens(tokens: string[]): Promise<void>;
}

export async function notifyByImpact(o: {
  store: ImpactNoticeStore;
  push: (m: PushMessage[]) => Promise<PushResult>;
  notify: boolean;
  now?: Date;
  freshDays?: number;
  log?: (m: string) => void;
}): Promise<number> {
  const log = o.log ?? console.log;
  const now = o.now ?? new Date();
  const cutoff = new Date(now.getTime() - (o.freshDays ?? 3) * DAY).toISOString().slice(0, 10);
  const pending = await o.store.pendingImpactNotices();
  if (!pending.length) return 0;
  // Only brand-new bills that haven't been decided: the point is to weigh in before the vote.
  const fresh = pending.filter((b) => b.outcome === null && (b.introducedOn ?? '') >= cutoff);

  let sent = 0;
  if (o.notify && fresh.length) {
    const messages: PushMessage[] = [];
    for (const city of new Set(fresh.map((b) => b.jurisdiction))) {
      const bills = fresh.filter((b) => b.jurisdiction === city);
      const followers = await o.store.impactFollowers(city);
      const matches = new Map<string, { bills: ImpactBill[]; group: ImpactId }>();
      for (const f of followers) {
        const mine = bills.filter((b) => b.impacts.some((i) => f.impacts.includes(i)));
        if (!mine.length) continue;
        const group = mine[0]!.impacts.find((i) => f.impacts.includes(i))!;
        if (isImpact(group)) matches.set(f.userId, { bills: mine, group });
      }
      if (!matches.size) continue;
      for (const { token, userId } of await o.store.tokensForUsers([...matches.keys()])) {
        const m = matches.get(userId)!;
        messages.push(
          m.bills.length === 1
            ? { to: token, title: `New bill affecting ${IMPACTS[m.group].toLowerCase()}`, body: m.bills[0]!.title, data: { billId: m.bills[0]!.billId } }
            : { to: token, title: `${m.bills.length} new bills affect groups you follow`, body: 'Vote before the council does.', data: { screen: 'vote' } },
        );
      }
    }
    if (messages.length) {
      try {
        const r = await o.push(messages);
        await o.store.deleteTokens(r.deadTokens);
        sent = r.sent;
      } catch (err) {
        log(`[impacts] push failed: ${(err as Error).message}`); // best-effort
      }
    }
  }
  await o.store.markImpactNotified(pending.map((b) => b.billId));
  log(`[impacts] ${pending.length} tagged bills checked, ${fresh.length} new, ${sent} pushes`);
  return sent;
}
