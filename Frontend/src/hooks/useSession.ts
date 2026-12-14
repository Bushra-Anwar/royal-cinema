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

export function useSession() {
  const [session, setSession] = useState<AuthSessionState>({
    isLoading: true,
    authenticated: false,
    role: null,
    accountCategory: null,
    companyId: null,
    branchId: null,
    user: null,
    error: null
  });

  const refreshSession = useCallback(async () => {
    setSession(prev => ({ ...prev, isLoading: true, error: null }));
    try {
      const res = await royalFetch<{
        ok?: boolean;
        role?: string;
        accountCategory?: string;
        companyId?: string | null;
        branchId?: string | null;
        user?: Record<string, unknown>;
      }>('/api/auth/session');

      if (res.ok && res.json?.ok && res.json.user) {
        setSession({
          isLoading: false,
          authenticated: true,
          role: res.json.role || String(res.json.user.role || ''),
          accountCategory: res.json.accountCategory || null,
          companyId: res.json.companyId ?? null,
          branchId: res.json.branchId ?? null,
          user: res.json.user,
          error: null
        });
      } else {
        setSession({
          isLoading: false,
          authenticated: false,
          role: null,
          accountCategory: null,
          companyId: null,
          branchId: null,
          user: null,
          error: null
        });
      }
    } catch (err) {
      setSession(prev => ({
        ...prev,
        isLoading: false,
        error: err instanceof Error ? err.message : 'Session check failed'
      }));
    }
  }, []);

  useEffect(() => {
    refreshSession();
  }, [refreshSession]);

  return { ...session, refreshSession };
}
