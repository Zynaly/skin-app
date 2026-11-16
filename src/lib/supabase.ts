import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

// The session is persisted with expo-sqlite's localStorage on native; browsers already have one.
if (Platform.OS !== 'web') {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('expo-sqlite/localStorage/install');
}

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
// Supabase renamed the "anon" key to "publishable"; the legacy name still works.
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

/** `null` when the project isn't configured: the app then runs in on-device demo mode. */
export const supabase =
  url && key
    ? createClient(url, key, {
        auth: {
          storage: globalThis.localStorage,
          autoRefreshToken: true,
          persistSession: true,
          detectSessionInUrl: false, // no URL to read a session from in a native app
        },
      })
    : null;

export const cloudEnabled = supabase !== null;

// Token auto-refresh runs on a timer; only run it while the app is in the foreground.
if (supabase) {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}
