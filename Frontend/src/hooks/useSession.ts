import { useEffect, useState, useCallback } from 'react';
import { royalFetch } from '../api/royalApiClient';

export interface AuthSessionState {
  isLoading: boolean;
  authenticated: boolean;
  role: string | null;
  accountCategory: string | null;
  companyId: string | null;
  branchId: string | null;
  user: Record<string, unknown> | null;
  error: string | null;
}

const SESSION_UI_CACHE_KEY = 'rc_session_ui_cache';

interface SessionApiPayload {
  ok?: boolean;
  role?: string;
  accountCategory?: string;
  companyId?: string | null;
  branchId?: string | null;
  user?: Record<string, unknown>;
}

let inflightSessionPromise: Promise<AuthSessionState> | null = null;
let lastResolvedSession: AuthSessionState | null = null;

function readCachedSessionMeta(): Partial<AuthSessionState> | null {
  try {
    const raw = sessionStorage.getItem(SESSION_UI_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AuthSessionState>;
    if (parsed && typeof parsed.authenticated === 'boolean') return parsed;
  } catch {
    // Ignore storage read errors
  }
  return null;
}

function writeCachedSessionMeta(state: AuthSessionState): void {
  try {
    if (!state.authenticated) {
      sessionStorage.removeItem(SESSION_UI_CACHE_KEY);
      return;
    }
    sessionStorage.setItem(
      SESSION_UI_CACHE_KEY,
      JSON.stringify({
        authenticated: true,
        role: state.role,
        accountCategory: state.accountCategory,
        companyId: state.companyId,
        branchId: state.branchId
      })
    );
  } catch {
    // Ignore storage write errors
  }
}

async function fetchSessionShared(force = false): Promise<AuthSessionState> {
  if (!force && inflightSessionPromise) return inflightSessionPromise;

  inflightSessionPromise = (async () => {
    try {
      const res = await royalFetch<SessionApiPayload>('/api/auth/session');
      if (res.ok && res.json?.ok && res.json.user) {
        const next: AuthSessionState = {
          isLoading: false,
          authenticated: true,
          role: res.json.role || String(res.json.user.role || ''),
          accountCategory: res.json.accountCategory || null,
          companyId: res.json.companyId ?? null,
          branchId: res.json.branchId ?? null,
          user: res.json.user,
          error: null
        };
        lastResolvedSession = next;
        writeCachedSessionMeta(next);
        return next;
      }
      const unauth: AuthSessionState = {
        isLoading: false,
        authenticated: false,
        role: null,
        accountCategory: null,
        companyId: null,
        branchId: null,
        user: null,
        error: null
      };
      lastResolvedSession = unauth;
      writeCachedSessionMeta(unauth);
      return unauth;
    } catch (err) {
      return {
        isLoading: false,
        authenticated: lastResolvedSession?.authenticated ?? false,
        role: lastResolvedSession?.role ?? null,
        accountCategory: lastResolvedSession?.accountCategory ?? null,
        companyId: lastResolvedSession?.companyId ?? null,
        branchId: lastResolvedSession?.branchId ?? null,
        user: lastResolvedSession?.user ?? null,
        error: err instanceof Error ? err.message : 'Session check failed'
      };
    } finally {
      inflightSessionPromise = null;
    }
  })();

  return inflightSessionPromise;
}

export function useSession() {
  const [session, setSession] = useState<AuthSessionState>(() => {
    if (lastResolvedSession) return lastResolvedSession;
    const cached = readCachedSessionMeta();
    return {
      isLoading: true,
      authenticated: Boolean(cached?.authenticated),
      role: cached?.role ?? null,
      accountCategory: cached?.accountCategory ?? null,
      companyId: cached?.companyId ?? null,
      branchId: cached?.branchId ?? null,
      user: null,
      error: null
    };
  });

  const refreshSession = useCallback(async (force = true) => {
    const next = await fetchSessionShared(force);
    setSession(next);
    return next;
  }, []);

  useEffect(() => {
    let active = true;
    fetchSessionShared(false).then(next => {
      if (active) setSession(next);
    });
    return () => {
      active = false;
    };
  }, []);

  return { ...session, refreshSession };
}
