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
    preferred_language: 'en' | 'kn' | 'hi';
    is_guest: boolean;
    is_active: boolean;
    assigned_zones: string[];
  };
}

export interface ApiClientConfig {
  baseUrl: string;
  storagePrefix: string;
  timeoutMs?: number;
}

export class ApiClient {
  private baseUrl: string;
  private storagePrefix: string;
  private timeoutMs: number;
  private session: StoredAuthSession | null = null;
  private refreshPromise: Promise<boolean> | null = null;

  constructor(config: ApiClientConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, '');
    this.storagePrefix = config.storagePrefix;
    this.timeoutMs = config.timeoutMs ?? 12000;
    this.session = this.loadSession();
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
      if (typeof window !== 'undefined' && window.localStorage) {
        const key = `${this.storagePrefix}_auth_session`;
        if (session) {
          window.localStorage.setItem(key, JSON.stringify(session));
        } else {
          window.localStorage.removeItem(key);
        }
      }
    } catch {
      // Ignore storage errors
    }
  }

  private loadSession(): StoredAuthSession | null {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const raw = window.localStorage.getItem(`${this.storagePrefix}_auth_session`);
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
          const refreshed = await this.tryRefreshToken();
          if (refreshed) {
            return await this.executeOnce<T>(path, options);
          }
          this.setSession(null);
        }

        const retryable =
          isIdempotent &&
          attempt < maxRetries &&
          (!(err instanceof ApiError) || err.status >= 502);
        if (!retryable) {
          throw err;
        }
        attempt += 1;
        await new Promise((r) => setTimeout(r, 250 * attempt));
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
        const msg =
          typeof parsed?.detail === 'string'
            ? parsed.detail
            : `Request failed with status ${response.status}`;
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

  private async tryRefreshToken(): Promise<boolean> {
    if (!this.session?.refreshToken) return false;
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
        return true;
      } catch {
        return false;
      } finally {
        this.refreshPromise = null;
      }
    })();

    return this.refreshPromise;
  }
}
