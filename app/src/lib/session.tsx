import type { Session } from '@supabase/supabase-js';
import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';

import { unregisterPush } from './notifications';
import { supabase } from './supabase';
import type { Jurisdiction, Profile } from './types';

interface SessionState {
  /** undefined while restoring from storage */
  session: Session | null | undefined;
  profile: Profile | null;
  /** The profile has been fetched (it can still be null if that failed). */
  profileLoaded: boolean;
  jurisdictions: Jurisdiction[];
  city: Jurisdiction | null;
  isAnonymous: boolean;
  startAnonymous(): Promise<void>;
  sendEmailCode(email: string): Promise<void>;
  verifyEmailCode(email: string, code: string): Promise<void>;
  /** Attach an email to an anonymous account so votes survive reinstalling. */
  linkEmail(email: string): Promise<void>;
  verifyLinkedEmail(email: string, code: string): Promise<void>;
  updateProfile(patch: Partial<Pick<Profile, 'jurisdiction_id' | 'notify_decided' | 'notify_upcoming' | 'district_id' | 'notify_impacts' | 'notify_subjects' | 'city_settings' | 'onboarded_at' | 'filters'>>): Promise<void>;
  /** Look at another city. Keeps the district picked in each one; alerts don't change. */
  switchCity(id: string): Promise<void>;
  /** Cities this person has added, always including the one on screen. */
  myCities: Jurisdiction[];
  districtIn(cityId: string): string | null;
  setDistrict(cityId: string, districtId: string | null): Promise<void>;
  /** Forget a city's settings. Votes there are kept. */
  removeCity(id: string): Promise<void>;
  signOut(): Promise<void>;
}

const Ctx = createContext<SessionState | null>(null);

export function useSession() {
  const v = use(Ctx);
  if (!v) throw new Error('useSession must be used inside <SessionProvider>');
  return v;
}

const fail = (error: { message: string } | null) => {
  if (error) throw new Error(error.message);
};

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  // Tagged with the user it belongs to, so a stale profile is never shown after switching accounts.
  const [loaded, setLoaded] = useState<{ userId: string; profile: Profile | null } | null>(null);
  const [jurisdictions, setJurisdictions] = useState<Jurisdiction[]>([]);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    supabase
      .from('jurisdictions')
      .select('id, name, body_name, member_noun, source_url, contact_url, sort_order, bills(count)')
      .order('sort_order')
      .then(({ data }) =>
        // Only offer cities that have bills loaded; a city appears by itself after its first successful ingest.
        setJurisdictions(
          (data ?? [])
            .filter((j) => (j.bills as unknown as { count: number }[] | null)?.[0]?.count)
            .map(({ bills: _bills, ...j }) => j),
        ),
      );
  }, []);

  const userId = session?.user.id;
  const profile = userId && loaded?.userId === userId ? loaded.profile : null;
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    const load = async (attempt = 0) => {
      const { data } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle();
      if (cancelled) return;
      // The profile row is created by a trigger right after sign-up; retry briefly if we raced it.
      if (!data && attempt < 3) return void setTimeout(() => load(attempt + 1), 400);
      setLoaded({ userId, profile: data });
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const updateProfile = useCallback<SessionState['updateProfile']>(
    async (patch) => {
      if (!userId) return;
      setLoaded((l) => (l?.profile ? { ...l, profile: { ...l.profile, ...patch } } : l));
      const { error } = await supabase.from('profiles').update(patch).eq('id', userId);
      fail(error);
    },
    [userId],
  );

  // New profiles start on a default city that may have no bills yet. The app shows the first city that does,
  // so save that one: alerts go by the saved city.
  const savedCity = profile?.jurisdiction_id;
  const fallbackCity = jurisdictions[0]?.id;
  const cityMissing = !!savedCity && !!fallbackCity && !jurisdictions.some((j) => j.id === savedCity);
  useEffect(() => {
    if (cityMissing && fallbackCity && userId) supabase.from('profiles').update({ jurisdiction_id: fallbackCity }).eq('id', userId).then(() => {});
  }, [cityMissing, fallbackCity, userId]);

  const profileLoaded = !!userId && loaded?.userId === userId;
  const city = jurisdictions.find((j) => j.id === savedCity) ?? jurisdictions[0] ?? null;
  const cityId = city?.id;
  const value = useMemo<SessionState>(
    () => ({
      session,
      profile,
      profileLoaded,
      jurisdictions,
      city,
      isAnonymous: Boolean(session?.user.is_anonymous),
      async startAnonymous() {
        fail((await supabase.auth.signInAnonymously()).error);
      },
      async sendEmailCode(email) {
        fail((await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: true } })).error);
      },
      async verifyEmailCode(email, code) {
        fail((await supabase.auth.verifyOtp({ email, token: code, type: 'email' })).error);
      },
      async linkEmail(email) {
        fail((await supabase.auth.updateUser({ email })).error);
      },
      async verifyLinkedEmail(email, code) {
        fail((await supabase.auth.verifyOtp({ email, token: code, type: 'email_change' })).error);
      },
      updateProfile,
      myCities: jurisdictions.filter((j) => j.id === cityId || (profile && j.id in profile.city_settings)),
      districtIn: (id) => (profile?.jurisdiction_id === id ? profile.district_id : (profile?.city_settings[id]?.district ?? null)),
      async setDistrict(id, districtId) {
        if (!profile) return;
        const { district: _old, ...rest } = profile.city_settings[id] ?? {};
        await updateProfile({
          city_settings: { ...profile.city_settings, [id]: districtId ? { ...rest, district: districtId } : rest },
          ...(profile.jurisdiction_id === id ? { district_id: districtId } : {}),
        });
      },
      async removeCity(id) {
        if (!profile) return;
        const { [id]: _gone, ...rest } = profile.city_settings;
        if (id !== cityId) return updateProfile({ city_settings: rest });
        const next = jurisdictions.find((j) => j.id in rest);
        if (!next) return; // always keep one
        await updateProfile({ city_settings: rest, jurisdiction_id: next.id, district_id: rest[next.id]?.district ?? null });
      },
      async switchCity(id) {
        if (!profile || profile.jurisdiction_id === id) return;
        const all = profile.city_settings;
        const from = profile.jurisdiction_id;
        const { district: _old, ...rest } = all[from] ?? {};
        const next: Profile['city_settings'] = { ...all, [id]: all[id] ?? {}, [from]: profile.district_id ? { ...rest, district: profile.district_id } : rest };
        await updateProfile({ jurisdiction_id: id, district_id: next[id]?.district ?? null, city_settings: next });
      },
      async signOut() {
        // Otherwise the next person on this device gets this account's alerts.
        await unregisterPush().catch(() => {});
        fail((await supabase.auth.signOut()).error);
      },
    }),
    [session, profile, profileLoaded, jurisdictions, city, cityId, updateProfile],
  );

  return <Ctx value={value}>{children}</Ctx>;
}
