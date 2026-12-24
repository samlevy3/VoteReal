import { Platform, Share } from 'react-native';

/** Public address of the web app; shared links point here. */
export const SITE_URL = (process.env.EXPO_PUBLIC_SITE_URL ?? 'https://votereal.heysamlevy.com').replace(/\/$/, '');

export const billUrl = (id: string) => `${SITE_URL}/bill/${id}`;

export type ShareResult = 'shared' | 'copied' | 'dismissed';

/**
 * The system share sheet on phones (and browsers that have one); otherwise copy the link.
 * The link carries its own preview (title, summary, image), so the message stays short.
 */
export async function shareLink(message: string, url: string): Promise<ShareResult> {
  if (Platform.OS !== 'web') {
    const r = await Share.share(Platform.OS === 'ios' ? { message, url } : { message: `${message} ${url}` });
    return r.action === Share.sharedAction ? 'shared' : 'dismissed';
  }
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  if (nav?.share) {
    try {
      await nav.share({ text: message, url });
      return 'shared';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'dismissed';
      // Fall through to copying (e.g. share not allowed in this context).
    }
  }
  await nav?.clipboard?.writeText(`${message} ${url}`);
  return 'copied';
}
