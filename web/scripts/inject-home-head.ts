// Build step: give the app shell the home-page preview, so every route has a sensible default.
// Bill pages get their own preview from the Worker at request time.
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { homePreview, withPreview } from '../src/preview.ts';

const dist = process.argv[2] ?? '../app/dist';
const site = (process.env.SITE_URL ?? 'https://votereal.heysamlevy.com').replace(/\/$/, '');
const file = join(dist, 'index.html');
const html = await readFile(file, 'utf8');
if (html.includes('property="og:title"')) {
  console.log('inject-home-head: already done');
} else {
  await writeFile(file, withPreview(html, homePreview(site), site));
  console.log('inject-home-head: home preview added');
}
