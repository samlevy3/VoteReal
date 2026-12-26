// Alerts for people who follow specific topics ("housing") or groups ("renters") instead of every new bill.
// Runs after the AI step, because it finishes the tagging. Works across all cities in one pass.
import type { PushMessage, PushResult } from './push.ts';
import { SUBJECTS, isSubject } from './subjects.ts';
import { IMPACTS, isImpact } from './taxonomy.ts';

const DAY = 86_400_000;

export interface ImpactBill {
  billId: string;
  jurisdiction: string;
  title: string;
  impacts: string[];
  subjects: string[];
  /** The AI step has finished with this bill. */
  tagged: boolean;
  outcome: string | null;
  introducedOn: string | null;
}

export interface ImpactNoticeStore {
  /** Bills that haven't been considered for these alerts yet. */
  pendingImpactNotices(): Promise<ImpactBill[]>;
  /** People who want only followed topics or groups for this city, and follow at least one. */
  impactFollowers(jurisdiction: string): Promise<{ userId: string; impacts: string[]; subjects: string[] }[]>;
  tokensForUsers(userIds: string[]): Promise<{ token: string; userId: string }[]>;
  markImpactNotified(billIds: string[]): Promise<void>;
  deleteTokens(tokens: string[]): Promise<void>;
}

/** Why this bill matches what someone follows, as the alert's title. */
function reason(b: ImpactBill, f: { impacts: string[]; subjects: string[] }, place = ''): string | null {
  const group = b.impacts.find((i) => f.impacts.includes(i));
  if (group && isImpact(group)) return `New ${place}bill affecting ${IMPACTS[group].toLowerCase()}`;
  const topic = b.subjects.find((s) => f.subjects.includes(s));
  return topic && isSubject(topic) ? `New ${place}bill: ${SUBJECTS[topic]}` : null;
}

export async function notifyByImpact(o: {
  store: ImpactNoticeStore;
  push: (m: PushMessage[]) => Promise<PushResult>;
  notify: boolean;
  now?: Date;
  freshDays?: number;
  /** City names for the alert titles: people can get alerts from several. */
  cityName?: (jurisdiction: string) => string;
  /** Cities where it's night: their bills wait for the next run. */
  quiet?: (jurisdiction: string) => boolean;
  log?: (m: string) => void;
}): Promise<number> {
  const log = o.log ?? console.log;
  const now = o.now ?? new Date();
  const cutoff = new Date(now.getTime() - (o.freshDays ?? 3) * DAY).toISOString().slice(0, 10);
  // A bill still waiting for the AI step waits here too, but for two days at most.
  const settled = new Date(now.getTime() - 2 * DAY).toISOString().slice(0, 10);
  const pending = (await o.store.pendingImpactNotices()).filter(
    (b) => (b.tagged || b.outcome !== null || (b.introducedOn ?? '') <= settled) && !(o.notify && o.quiet?.(b.jurisdiction)),
  );
  if (!pending.length) return 0;
  // Only brand-new bills that haven't been decided: the point is to weigh in before the vote.
  const fresh = pending.filter((b) => b.outcome === null && (b.introducedOn ?? '') >= cutoff);

  let sent = 0;
  if (o.notify && fresh.length) {
    const messages: PushMessage[] = [];
    for (const city of new Set(fresh.map((b) => b.jurisdiction))) {
      const bills = fresh.filter((b) => b.jurisdiction === city);
      const place = o.cityName ? `${o.cityName(city)} ` : '';
      const followers = await o.store.impactFollowers(city);
      const matches = new Map<string, { bills: ImpactBill[]; why: string }>();
      for (const f of followers) {
        const mine = bills.filter((b) => reason(b, f));
        if (!mine.length) continue;
        matches.set(f.userId, { bills: mine, why: reason(mine[0]!, f, place)! });
      }
      if (!matches.size) continue;
      for (const { token, userId } of await o.store.tokensForUsers([...matches.keys()])) {
        const m = matches.get(userId)!;
        messages.push(
          m.bills.length === 1
            ? { to: token, title: m.why, body: m.bills[0]!.title, data: { billId: m.bills[0]!.billId } }
            : { to: token, title: `${m.bills.length} new ${place}bills you follow`, body: 'Vote before the council does.', data: { screen: 'vote', city } },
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
  log(`[impacts] ${pending.length} bills checked, ${fresh.length} new, ${sent} pushes`);
  return sent;
}
