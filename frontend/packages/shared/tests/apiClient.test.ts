import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiClient, ApiError } from '../src/services/apiClient';

describe('ApiClient error formatting and session expiration handling', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('formats Pydantic array detail and errors payloads cleanly', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          detail: [{ loc: ['body', 'address_label'], msg: 'String should have at least 3 characters' }],
        }),
        { status: 422, headers: { 'Content-Type': 'application/json' } }
      )
    );
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    const client = new ApiClient({ baseUrl: 'http://127.0.0.1:8000', storagePrefix: 'fg_test' });
    await expect(client.request('/api/v1/reports', { method: 'POST', auth: false, body: {} })).rejects.toMatchObject({
      name: 'ApiError',
      status: 422,
      message: 'address_label: String should have at least 3 characters',
    });

    mockFetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          errors: [{ loc: ['body', 'password'], msg: 'String should have at least 8 characters' }],
        }),
        { status: 422, headers: { 'Content-Type': 'application/json' } }
      )
    );
    await expect(client.request('/api/v1/auth/register', { method: 'POST', auth: false, body: {} })).rejects.toBeInstanceOf(
      ApiError
    );
  });

  it('rotates refresh token on 401 and emits onSessionExpired if refresh fails', async () => {
    const expiredSpy = vi.fn();
    const client = new ApiClient({ baseUrl: 'http://127.0.0.1:8000', storagePrefix: 'fg_test_rot' });
    client.onSessionExpired(expiredSpy);

    const demoUser = {
      id: 'u1',
      email: 'citizen@demo.test',
      full_name: 'Demo Citizen',
      role: 'CITIZEN' as const,
      preferred_language: 'en' as const,
      is_guest: false,
      is_active: true,
      assigned_zones: [],
    };
    client.setSession({ accessToken: 'old-access', refreshToken: 'old-refresh', user: demoUser });

    const mockFetch = vi
      .fn()
      // 1st call: protected GET -> 401
      .mockResolvedValueOnce(new Response(JSON.stringify({ detail: 'Token expired' }), { status: 401 }))
      // 2nd call: refresh -> 200 new pair
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            access_token: 'new-access',
            refresh_token: 'new-refresh',
            user: demoUser,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      // 3rd call: retried protected GET -> 200
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      );
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    const okRes = await client.request<{ ok: boolean }>('/api/v1/reports/mine');
    expect(okRes.ok).toBe(true);
    expect(client.getSession()?.accessToken).toBe('new-access');
    expect(expiredSpy).not.toHaveBeenCalled();

    // Now simulate expired refresh token -> clears session & fires listener
    mockFetch
      .mockResolvedValueOnce(new Response(JSON.stringify({ detail: 'Expired' }), { status: 401 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ detail: 'Refresh revoked' }), { status: 401 }));

    await expect(client.request('/api/v1/reports/mine')).rejects.toBeInstanceOf(ApiError);
    expect(client.getSession()).toBeNull();
    expect(expiredSpy).toHaveBeenCalledTimes(1);
  });

  it('persists session via SyncStorageAdapter across restarts and keeps session on transient refresh failures', async () => {
    const backing = new Map<string, string>();
    const storage = {
      getItem: (k: string) => backing.get(k) ?? null,
      setItem: (k: string, v: string) => {
        backing.set(k, v);
      },
      removeItem: (k: string) => {
        backing.delete(k);
      },
    };

    const user = {
      id: 'cit-persist-1',
      email: 'persist@citizen.demo',
      full_name: 'Persisted Citizen',
      role: 'CITIZEN' as const,
      preferred_language: 'en' as const,
      is_guest: false,
      is_active: true,
      assigned_zones: [],
    };

    const firstLaunch = new ApiClient({
      baseUrl: 'http://127.0.0.1:8000',
      storagePrefix: 'fg_native_test',
      storage,
    });
    firstLaunch.setSession({
      accessToken: 'tok-access-1',
      refreshToken: 'tok-refresh-1',
      user,
    });

    // Simulate app close + reopen with a fresh ApiClient reading the same native storage
    const reopened = new ApiClient({
      baseUrl: 'http://127.0.0.1:8000',
      storagePrefix: 'fg_native_test',
      storage,
    });
    expect(reopened.getSession()?.accessToken).toBe('tok-access-1');
    expect(reopened.getSession()?.user.email).toBe('persist@citizen.demo');

    // Simulate 401 followed by a transient network outage during refresh: session must NOT be wiped
    const expiredSpy = vi.fn();
    reopened.onSessionExpired(expiredSpy);
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ detail: 'Expired' }), { status: 401 }))
      .mockRejectedValueOnce(new Error('Network request failed'));
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    await expect(reopened.request('/api/v1/reports/mine')).rejects.toBeInstanceOf(ApiError);
    expect(reopened.getSession()?.refreshToken).toBe('tok-refresh-1');
    expect(expiredSpy).not.toHaveBeenCalled();
  });
});
