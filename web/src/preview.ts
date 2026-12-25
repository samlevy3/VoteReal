// Link-preview tags for shared links. Pure functions, used by the Worker (per bill) and the build (home page).
// Never puts a bill's outcome in a preview: the app hides results until you've voted.

export interface PreviewBill {
  id: string;
  file_number: string;
  title: string;
  outcome: string | null;
  next_vote_on: string | null;
  ai_summary: { one_liner?: string } | null;
  ai_hidden: boolean;
  official_summary: string | null;
  jurisdictions: { body_name: string } | null;
}

export interface Preview {
  title: string;
  description: string;
  url: string;
}

export const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const clip = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1).replace(/\s+\S*$/, '')}…`);

const fmtDate = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

export function homePreview(site: string): Preview {
  return {
    title: 'Open Seat: vote on your city council’s bills',
    description: 'Vote on the bills your city council is deciding, then see which councilmembers vote like you.',
    url: `${site}/`,
  };
}

export function billPreview(b: PreviewBill, site: string): Preview {
  const body = b.jurisdictions?.body_name ?? 'council';
  const summary = (!b.ai_hidden && b.ai_summary?.one_liner) || b.official_summary || b.title;
  const call = b.outcome
    ? `Vote on it, then see how the ${body} voted.`
    : b.next_vote_on
      ? `Vote before the ${body} does (${fmtDate(b.next_vote_on)}).`
      : `Vote before the ${body} does.`;
  return {
    title: clip(`${b.title} (${b.file_number})`, 110),
    description: `${clip(summary.replace(/\s+/g, ' ').trim(), 200)} ${call}`,
    url: `${site}/bill/${b.id}`,
  };
}

/** The <meta> tags (everything but <title>) for a preview. */
export function metaTags(p: Preview, site: string): string {
  const t = esc(p.title);
  const d = esc(p.description);
  return [
    `<meta name="description" content="${d}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="Open Seat">`,
    `<meta property="og:title" content="${t}">`,
    `<meta property="og:description" content="${d}">`,
    `<meta property="og:url" content="${esc(p.url)}">`,
    `<meta property="og:image" content="${site}/og.png">`,
    `<meta property="og:image:width" content="1200">`,
    `<meta property="og:image:height" content="630">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<link rel="canonical" href="${esc(p.url)}">`,
  ].join('\n');
}

/** String version, for the build step (the Worker uses HTMLRewriter instead). */
export function withPreview(html: string, p: Preview, site: string): string {
  return html
    .replace(/<title>[\s\S]*?<\/title>/i, `<title>${esc(p.title)}</title>`)
    .replace(/<\/head>/i, `${metaTags(p, site)}\n</head>`);
}
