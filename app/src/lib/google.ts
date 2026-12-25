import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { Alert, Platform } from 'react-native';

import { supabase } from './supabase';

/** Hidden until the Google provider is configured in Supabase (see README, "Google sign-in"). */
export const googleAuthEnabled = process.env.EXPO_PUBLIC_GOOGLE_AUTH === 'true';

/** The Google account already belongs to another Open Seat account, so it can't be attached to this one. */
export const ALREADY_USED = 'identity_already_exists';

export class GoogleAuthError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

const redirectTo = (path: string) =>
  Platform.OS === 'web' ? `${window.location.origin}${path}` : Linking.createURL('auth-callback');

/**
 * mode 'link': attach Google to the current (anonymous) account, so its votes are kept.
 * mode 'signIn': switch to the Open Seat account that already uses this Google login.
 * On the web this leaves the page and comes back to returnTo; that page should call takeRedirectError().
 */
export async function continueWithGoogle(mode: 'link' | 'signIn', returnTo = '/settings'): Promise<void> {
  const native = Platform.OS !== 'web';
  const options = { redirectTo: redirectTo(returnTo), skipBrowserRedirect: native };
  const { data, error } =
    mode === 'link'
      ? await supabase.auth.linkIdentity({ provider: 'google', options })
      : await supabase.auth.signInWithOAuth({ provider: 'google', options });
  if (error) throw new GoogleAuthError(error.code ?? 'error', error.message);
  if (!native || !data?.url) return;

  const result = await WebBrowser.openAuthSessionAsync(data.url, options.redirectTo);
  if (result.type !== 'success') return; // closed by the user
  const params = readParams(result.url);
  if (params.error_code || params.error) {
    throw new GoogleAuthError(params.error_code ?? params.error!, params.error_description ?? 'Google sign-in failed');
  }
  if (params.code) {
    const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(params.code);
    if (exchangeError) throw new GoogleAuthError(exchangeError.code ?? 'error', exchangeError.message);
  }
}

/** On the web, an OAuth error comes back in the URL. Read it once and clean the URL. */
export function takeRedirectError(): GoogleAuthError | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  const params = readParams(window.location.href);
  const code = params.error_code ?? params.error;
  if (!code) return null;
  window.history.replaceState(null, '', window.location.pathname);
  return new GoogleAuthError(code, params.error_description ?? 'Google sign-in failed');
}

function readParams(url: string): Record<string, string | undefined> {
  const out: Record<string, string> = {};
  const q = url.indexOf('?');
  const h = url.indexOf('#');
  const query = q >= 0 ? url.slice(q + 1, h > q ? h : undefined) : '';
  const hash = h >= 0 ? url.slice(h + 1) : '';
  for (const part of [query, hash]) new URLSearchParams(part).forEach((v, k) => (out[k] = v));
  return out;
}

/** Alert.alert does nothing on react-native-web, so confirm with the browser there. */
export function confirmAction(title: string, message: string, confirmLabel: string): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(window.confirm(`${title}\n\n${message}`));
  return new Promise((resolve) =>
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
      { text: confirmLabel, onPress: () => resolve(true) },
    ]),
  );
}
