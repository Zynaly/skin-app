// Supabase calls: auth, profile, and scan-result sync. Photos and chats never leave the device.

import type { User as SupabaseUser } from '@supabase/supabase-js';

import { supabase } from '@/lib/supabase';
import type { BodyArea, Feature, Prediction, Risk, Role, Scan, User } from '@/types';

function client() {
  if (!supabase) throw new Error('Cloud accounts are not configured.');
  return supabase;
}

/** Turn Supabase/network errors into messages a patient can act on. */
export function friendlyError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (/invalid login credentials/i.test(msg)) return 'Incorrect email or password.';
  if (/email not confirmed/i.test(msg)) return 'Please confirm your email first. Check your inbox for the link.';
  if (/already registered|already been registered/i.test(msg)) return 'An account with this email already exists. Sign in instead.';
  if (/password should be at least|weak password/i.test(msg)) return 'Password is too weak. Use at least 8 characters.';
  if (/rate limit|too many requests|security purposes/i.test(msg)) return 'Too many attempts. Please wait a minute and try again.';
  if (/network request failed|failed to fetch|fetch failed|timeout/i.test(msg)) return 'Could not reach the server. Check your internet connection.';
  return msg || 'Something went wrong. Please try again.';
}

interface ProfileRow {
  name: string;
  role: Role;
  licence: string | null;
}

function toUser(u: SupabaseUser, profile?: ProfileRow | null): User {
  const meta = (u.user_metadata ?? {}) as Partial<Record<'name' | 'role' | 'licence', string>>;
  const role = (profile?.role ?? meta.role) === 'clinician' ? 'clinician' : 'patient';
  return {
    id: u.id,
    email: u.email ?? '',
    name: profile?.name || meta.name || (u.email ?? '').split('@')[0],
    role,
    licence: profile?.licence ?? meta.licence ?? undefined,
    createdAt: Date.parse(u.created_at) || Date.now(),
  };
}

async function withProfile(u: SupabaseUser): Promise<User> {
  const { data } = await client().from('profiles').select('name, role, licence').eq('id', u.id).maybeSingle();
  return toUser(u, data as ProfileRow | null);
}

// ─────────────────────────────── auth ───────────────────────────────

export interface SignUpData {
  name: string;
  email: string;
  password: string;
  role: Role;
  licence?: string;
}

/** Returns the new user, or `null` when the project requires email confirmation first. */
export async function cloudSignUp(input: SignUpData): Promise<User | null> {
  const { data, error } = await client().auth.signUp({
    email: input.email.trim(),
    password: input.password,
    options: { data: { name: input.name.trim(), role: input.role, licence: input.licence ?? '' } },
  });
  if (error) throw new Error(friendlyError(error));
  // With "Confirm email" on, Supabase returns a user but no session. An empty identities
  // list means the address is already registered (it never leaks that directly).
  if (data.user && data.user.identities?.length === 0) throw new Error(friendlyError('User already registered'));
  if (!data.session || !data.user) return null;
  return withProfile(data.user);
}

export async function cloudSignIn(email: string, password: string): Promise<User> {
  const { data, error } = await client().auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw new Error(friendlyError(error));
  return withProfile(data.user);
}

export async function cloudSignOut() {
  await client().auth.signOut();
}

export async function cloudResetPassword(email: string) {
  const { error } = await client().auth.resetPasswordForEmail(email.trim());
  if (error) throw new Error(friendlyError(error));
}

/** The signed-in user restored from the persisted session, if any. Works offline. */
export async function cloudRestoreUser(): Promise<User | null> {
  const { data } = await client().auth.getSession();
  const u = data.session?.user;
  if (!u) return null;
  try {
    return await withProfile(u);
  } catch {
    return toUser(u); // offline: fall back to the metadata stored with the session
  }
}

/** Subscribe to sign-outs triggered by the server (revoked session, expired refresh token). */
export function onCloudSignedOut(callback: () => void) {
  const { data } = client().auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT') callback();
  });
  return () => data.subscription.unsubscribe();
}

export async function cloudDeleteAccount() {
  const { error } = await client().rpc('delete_account');
  if (error) throw new Error(friendlyError(error));
  await client().auth.signOut({ scope: 'local' });
}

// ─────────────────────────────── scans ───────────────────────────────

interface ScanRow {
  id: string;
  body_area: BodyArea;
  created_at: string;
  predictions: Prediction[];
  features: Feature[];
  cam: number[];
  cam_size: number;
  risk: Risk;
  quality: Scan['quality'];
  model: string;
  inference_ms: number;
}

/** Cloud scans have no photo: it stays on the device that captured it. */
const fromRow = (r: ScanRow): Scan => ({
  id: r.id,
  imageUri: '',
  bodyArea: r.body_area,
  createdAt: Date.parse(r.created_at),
  predictions: r.predictions,
  features: r.features,
  cam: r.cam,
  camSize: r.cam_size,
  risk: r.risk,
  quality: r.quality,
  model: r.model,
  inferenceMs: r.inference_ms,
});

const toRow = (userId: string, s: Scan) => ({
  user_id: userId,
  id: s.id,
  body_area: s.bodyArea,
  created_at: new Date(s.createdAt).toISOString(),
  predictions: s.predictions,
  features: s.features,
  cam: s.cam,
  cam_size: s.camSize,
  risk: s.risk,
  quality: s.quality,
  model: s.model,
  inference_ms: s.inferenceMs,
});

export async function cloudFetchScans(userId: string): Promise<Scan[]> {
  const { data, error } = await client()
    .from('scans')
    .select('id, body_area, created_at, predictions, features, cam, cam_size, risk, quality, model, inference_ms')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(500);
  if (error) throw new Error(friendlyError(error));
  return (data as ScanRow[]).map(fromRow);
}

export async function cloudUpsertScans(userId: string, scans: Scan[]) {
  if (!scans.length) return;
  const { error } = await client()
    .from('scans')
    .upsert(scans.map((s) => toRow(userId, s)), { onConflict: 'user_id,id' });
  if (error) throw new Error(friendlyError(error));
}

/** Delete the given scan ids, or every scan of the user when `ids` is omitted. */
export async function cloudDeleteScans(userId: string, ids?: string[]) {
  if (ids && !ids.length) return;
  let q = client().from('scans').delete().eq('user_id', userId);
  if (ids) q = q.in('id', ids);
  const { error } = await q;
  if (error) throw new Error(friendlyError(error));
}
