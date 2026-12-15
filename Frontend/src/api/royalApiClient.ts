/**
 * Royal Cinema ERP — Typed Frontend API Client
 * Reuses existing Node.js REST endpoints, HttpOnly rc_session cookie, and Bearer token fallback.
 */

export interface ApiResponse<T = unknown> {
  ok: boolean;
  statusCode?: number;
  message?: string;
  error?: string;
  data?: T;
}

export function getAuthHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = { ...extra };
  try {
    const token = localStorage.getItem('royal_erp_token');
    if (token && !headers.Authorization) {
      headers.Authorization = `Bearer ${token}`;
    }
  } catch {
    // Storage access unavailable
  }
  return headers;
}

const inflightGetRequests = new Map<string, Promise<{ status: number; ok: boolean; json: unknown }>>();
const DEFAULT_TIMEOUT_MS = 15000;

export async function royalFetch<T = unknown>(
  url: string,
  init: RequestInit = {},
  retryTransient = true
): Promise<{ status: number; ok: boolean; json: T | null }> {
  const method = (init.method || 'GET').toUpperCase();
  const isIdempotentGet = method === 'GET' || method === 'HEAD';

  if (isIdempotentGet && !init.signal && inflightGetRequests.has(url)) {
    return inflightGetRequests.get(url) as Promise<{ status: number; ok: boolean; json: T | null }>;
  }

  const mergedHeaders = getAuthHeaders((init.headers as Record<string, string>) || {});
  const attempts = retryTransient && isIdempotentGet ? 2 : 1;

  const runner = (async () => {
    for (let i = 0; i < attempts; i++) {
      const controller = !init.signal && typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS) : null;
      try {
        const res = await fetch(url, {
          ...init,
          credentials: 'include',
          headers: mergedHeaders,
          cache: init.cache || 'no-store',
          signal: init.signal || controller?.signal
        });
        if (res.status >= 500 && i === 0 && attempts > 1) {
          await new Promise(r => setTimeout(r, 350));
          continue;
        }
        const json = (await res.json().catch(() => null)) as T | null;
        return { status: res.status, ok: res.ok, json };
      } catch (err) {
        if (i === 0 && attempts > 1) {
          await new Promise(r => setTimeout(r, 350));
          continue;
        }
        throw err;
      } finally {
        if (timer) clearTimeout(timer);
      }
    }
    return { status: 0, ok: false, json: null };
  })();

  if (isIdempotentGet && !init.signal) {
    inflightGetRequests.set(url, runner as Promise<{ status: number; ok: boolean; json: unknown }>);
    runner.finally(() => inflightGetRequests.delete(url)).catch(() => {});
  }

  return runner;
}
