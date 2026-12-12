export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(message: string, status = 500, code = 'API_ERROR') {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export interface StoredAuthSession {
  accessToken: string;
  refreshToken: string;
  user: {
    id: string;
    email: string;
    phone?: string | null;
    full_name: string;
    role: 'CITIZEN' | 'RESPONDER' | 'OPERATOR' | 'ADMIN';
    ward_id?: string | null;
    preferred_language: 'en' | 'kn' | 'hi' | 'te';
    is_guest: boolean;
    is_active: boolean;
    assigned_zones: string[];
  };
}

export interface SyncStorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface ApiClientConfig {
  baseUrl: string;
  storagePrefix: string;
  timeoutMs?: number;
  storage?: SyncStorageAdapter;
}

export class ApiClient {
  private baseUrl: string;
  private storagePrefix: string;
  private timeoutMs: number;
  private storage: SyncStorageAdapter | null;
  private session: StoredAuthSession | null = null;
  private refreshPromise: Promise<'ok' | 'rejected' | 'transient'> | null = null;
  private sessionExpiredListeners = new Set<() => void>();

  constructor(config: ApiClientConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, '');
    this.storagePrefix = config.storagePrefix;
    this.timeoutMs = config.timeoutMs ?? 12000;
    this.storage =
      config.storage ??
      (typeof window !== 'undefined' && window.localStorage ? window.localStorage : null);
    this.session = this.loadSession();
  }

  public onSessionExpired(listener: () => void): () => void {
    this.sessionExpiredListeners.add(listener);
    return () => {
      this.sessionExpiredListeners.delete(listener);
    };
  }

  public async ensureFreshSession(): Promise<boolean> {
    return (await this.tryRefreshToken()) === 'ok';
  }

  public getBaseUrl(): string {
    return this.baseUrl;
  }

  public getWebSocketUrl(): string {
    const wsBase = this.baseUrl.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');
    const token = this.session?.accessToken ?? '';
    return `${wsBase}/api/v1/ws?token=${encodeURIComponent(token)}`;
  }

  public getSession(): StoredAuthSession | null {
    return this.session;
  }

  public setSession(session: StoredAuthSession | null): void {
    this.session = session;
    try {
      if (this.storage) {
        const key = `${this.storagePrefix}_auth_session`;
        if (session) {
          this.storage.setItem(key, JSON.stringify(session));
        } else {
          this.storage.removeItem(key);
        }
      }
    } catch {
      // Ignore storage errors
    }
  }

  private loadSession(): StoredAuthSession | null {
    try {
      if (this.storage) {
        const raw = this.storage.getItem(`${this.storagePrefix}_auth_session`);
        if (raw) {
          return JSON.parse(raw) as StoredAuthSession;
        }
      }
    } catch {
      // Ignore
    }
    return null;
  }

  public async request<T>(
    path: string,
    options: {
      method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
      body?: unknown;
      formData?: FormData;
      auth?: boolean;
      signal?: AbortSignal;
      retries?: number;
    } = {}
  ): Promise<T> {
    const method = options.method ?? 'GET';
    const isIdempotent = method === 'GET';
    const maxRetries = isIdempotent ? (options.retries ?? 2) : 0;

    let attempt = 0;
    while (true) {
      try {
        return await this.executeOnce<T>(path, options);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401 && options.auth !== false && this.session?.refreshToken) {
          const outcome = await this.tryRefreshToken();
          if (outcome === 'ok') {
            return await this.executeOnce<T>(path, options);
          }
          if (outcome === 'rejected') {
            this.setSession(null);
            for (const listener of this.sessionExpiredListeners) {
              listener();
            }
          }
        }

        const retryable =
          isIdempotent &&
          attempt < maxRetries &&
          (!(err instanceof ApiError) || err.status >= 502);
        if (!retryable) {
          throw err;
        }
        attempt += 1;
        const backoffMs = Math.min(2000, 250 * 2 ** (attempt - 1));
        const jitterMs = Math.floor(Math.random() * 180);
        await new Promise((r) => setTimeout(r, backoffMs + jitterMs));
      }
    }
  }

  private async executeOnce<T>(
    path: string,
    options: {
      method?: string;
      body?: unknown;
      formData?: FormData;
      auth?: boolean;
      signal?: AbortSignal;
    }
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    if (options.signal) {
      if (options.signal.aborted) controller.abort();
      else options.signal.addEventListener('abort', () => controller.abort(), { once: true });
    }

    const headers: Record<string, string> = {};
    if (!options.formData && options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (options.auth !== false && this.session?.accessToken) {
      headers['Authorization'] = `Bearer ${this.session.accessToken}`;
    }

    try {
      const response = await fetch(`${this.baseUrl}${path}`, {
        method: options.method ?? 'GET',
        headers,
        body: options.formData
          ? options.formData
          : options.body !== undefined
            ? JSON.stringify(options.body)
            : undefined,
        signal: controller.signal,
      });

      const text = await response.text();
      let parsed: any = null;
      if (text) {
        try {
          parsed = JSON.parse(text);
        } catch {
          parsed = { detail: text };
        }
      }

      if (!response.ok) {
        let msg = `Request failed with status ${response.status}`;
        if (Array.isArray(parsed?.errors) && parsed.errors.length > 0) {
          msg = parsed.errors
            .map((e: any) => {
              const field = Array.isArray(e?.loc) ? e.loc[e.loc.length - 1] : '';
              return field ? `${field}: ${e?.msg || 'invalid value'}` : e?.msg || 'Validation error';
            })
            .join('; ');
        } else if (Array.isArray(parsed?.detail) && parsed.detail.length > 0) {
          msg = parsed.detail
            .map((e: any) => {
              const field = Array.isArray(e?.loc) ? e.loc[e.loc.length - 1] : '';
              return field ? `${field}: ${e?.msg || 'invalid value'}` : e?.msg || 'Validation error';
            })
            .join('; ');
        } else if (typeof parsed?.detail === 'string') {
          msg = parsed.detail;
        }
        throw new ApiError(msg, response.status, parsed?.code ?? `HTTP_${response.status}`);
      }

      return parsed as T;
    } catch (err: any) {
      if (err instanceof ApiError) throw err;
      if (err?.name === 'AbortError') {
        throw new ApiError('Request timed out or was cancelled.', 408, 'TIMEOUT');
      }
      throw new ApiError(
        err?.message || 'Unable to reach FLOODGUARD backend API.',
        0,
        'NETWORK_ERROR'
      );
    } finally {
      clearTimeout(timer);
    }
  }

  private async tryRefreshToken(): Promise<'ok' | 'rejected' | 'transient'> {
    if (!this.session?.refreshToken) return 'rejected';
    if (this.refreshPromise) return this.refreshPromise;

    this.refreshPromise = (async () => {
      try {
        const res = await this.executeOnce<{
          access_token: string;
          refresh_token: string;
          user: StoredAuthSession['user'];
        }>('/api/v1/auth/refresh', {
          method: 'POST',
          auth: false,
          body: { refresh_token: this.session?.refreshToken },
        });
        this.setSession({
          accessToken: res.access_token,
          refreshToken: res.refresh_token,
          user: res.user,
        });
        return 'ok';
      } catch (err) {
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          return 'rejected';
        }
        return 'transient';
      } finally {
        this.refreshPromise = null;
      }
    })();

    return this.refreshPromise;
  }
}
