// Open Seat web: static assets with app routing (every route gets the app with a 200), plus link previews.
// Only /bill/* reaches this code (run_worker_first in wrangler.jsonc); everything else is served straight
// from the assets. For a bill page we take the app shell and swap in that bill's title and summary.
import { billPreview, esc, metaTags, type PreviewBill } from './preview';

export interface Env {
  ASSETS: Fetcher;
  SUPABASE_URL: string;
  /** Publishable key: public by design, row-level security limits it to public data. */
  SUPABASE_KEY: string;
  SITE_URL: string;
}

const BILL_PATH = /^\/bill\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i;
const CACHE_SECONDS = 300;

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const match = BILL_PATH.exec(url.pathname);
    if (!match || request.method !== 'GET') return env.ASSETS.fetch(request);

    // The app shell, exactly as for any other route.
    const shell = await env.ASSETS.fetch(new Request(new URL('/', url), request));
    if (!shell.ok) return shell;

    let bill: PreviewBill | null = null;
    try {
      bill = await fetchBill(match[1]!.toLowerCase(), env, ctx);
    } catch (err) {
      console.error('bill preview lookup failed', err); // fall through: the app still loads
    }
    if (!bill) return shell;

    const site = env.SITE_URL.replace(/\/$/, '');
    const p = billPreview(bill, site);
    const remove = { element: (el: Element) => void el.remove() };
    const page = new HTMLRewriter()
      // Drop the shell's default (home page) preview, so bots only see this bill's.
      .on('meta[property^="og:"]', remove)
      .on('meta[name="description"]', remove)
      .on('meta[name="twitter:card"]', remove)
      .on('link[rel="canonical"]', remove)
      .on('title', { element: (el) => void el.setInnerContent(esc(p.title), { html: true }) })
      .on('head', { element: (el) => void el.append(metaTags(p, site), { html: true }) })
      .transform(shell);

    const headers = new Headers(page.headers);
    headers.set('Cache-Control', `public, max-age=${CACHE_SECONDS}`);
    return new Response(page.body, { status: 200, headers });
  },
} satisfies ExportedHandler<Env>;

/** One bill's preview fields, cached at the edge for a few minutes. */
async function fetchBill(id: string, env: Env, ctx: ExecutionContext): Promise<PreviewBill | null> {
  const cols = 'id,file_number,title,outcome,next_vote_on,ai_summary,ai_hidden,official_summary,jurisdictions(body_name)';
  const api = `${env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/bills?select=${cols}&id=eq.${id}&withdrawn=eq.false`;
  const cacheKey = new Request(`https://cache.votereal.internal/bill/${id}`);
  const cache = caches.default;

  const hit = await cache.match(cacheKey);
  if (hit) return parse(await hit.json());

  const res = await fetch(api, { headers: { apikey: env.SUPABASE_KEY, Authorization: `Bearer ${env.SUPABASE_KEY}` } });
  if (!res.ok) throw new Error(`Supabase HTTP ${res.status}`);
  const rows = await res.json();
  const stored = new Response(JSON.stringify(rows), {
    headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${CACHE_SECONDS}` },
  });
  ctx.waitUntil(cache.put(cacheKey, stored));
  return parse(rows);
}

const parse = (rows: unknown): PreviewBill | null => (Array.isArray(rows) && rows[0] ? (rows[0] as PreviewBill) : null);
