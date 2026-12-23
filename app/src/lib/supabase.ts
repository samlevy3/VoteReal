import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

import { authStorage } from './storage';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

export const isConfigured = Boolean(url && key);

/** Email sign-in needs custom SMTP in Supabase; keep it hidden until that's set up. */
export const emailAuthEnabled = process.env.EXPO_PUBLIC_EMAIL_AUTH === 'true';

// Placeholder values keep the app bootable (it shows a setup screen) before .env is filled in.
export const supabase = createClient(url ?? 'http://localhost:54321', key ?? 'missing-key', {
  auth: {
    storage: authStorage,
    autoRefreshToken: true,
    persistSession: true,
    // PKCE: OAuth (Google) returns ?code=…; on the web supabase-js exchanges it on load.
    flowType: 'pkce',
    detectSessionInUrl: Platform.OS === 'web',
  },
});

// Refresh tokens only while the app is in the foreground (Supabase's recommendation for RN).
if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}
