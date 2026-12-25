import { clearAuthSession, ExtOrgInfo, loadExtState, saveAuthSession } from './storage';

export class ExtApiError extends Error {
  status: number;
  code: string;

  constructor(message: string, status: number, code = 'ERROR') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) throw new Error('Please enter an AssetFlow Server URL.');
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Invalid URL format. Example: https://assetflow.company.com');
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('Only http:// and https:// URLs are supported.');
  }
  return `${parsed.protocol}//${parsed.host}`;
}

export interface ServerHealthResult {
  service: string;
  extensionCompatible: boolean;
  setupCompleted: boolean;
  appName: string;
  organization: ExtOrgInfo | null;
}

export async function probeAssetFlowServer(serverUrl: string): Promise<ServerHealthResult> {
  const normalized = normalizeServerUrl(serverUrl);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`${normalized}/api/extension/health`, {
      method: 'GET',
      signal: controller.signal,
      credentials: 'omit',
    });
    if (!res.ok) throw new Error(`Server responded with HTTP ${res.status}.`);
    const data = await res.json();
    if (data?.service !== 'assetflow' || !data?.extensionCompatible) {
      throw new Error('The target URL is not a compatible AssetFlow server.');
    }
    return data as ServerHealthResult;
  } catch (err: any) {
    if (err.name === 'AbortError') {
      throw new Error('Connection timed out. Check the URL and network access.');
    }
    throw new Error(err.message || 'Unable to reach AssetFlow server.');
  } finally {
    clearTimeout(timeout);
  }
}

// Single-flight refresh lock so parallel 401s only rotate the refresh token once
let refreshPromise: Promise<string | null> | null = null;

async function refreshAccessToken(serverUrl: string): Promise<string | null> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    try {
      const state = await loadExtState();
      if (!state.refreshToken || state.serverUrl !== serverUrl) return null;

      const res = await fetch(`${serverUrl}/api/extension/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: state.refreshToken }),
        credentials: 'omit',
      });
      if (!res.ok) {
        await clearAuthSession();
        return null;
      }
      const data = await res.json();
      await saveAuthSession({
        accessToken: data.accessToken,
        accessExpiresAt: data.accessExpiresAt,
        refreshToken: data.refreshToken,
        refreshExpiresAt: data.refreshExpiresAt,
        user: data.user,
      });
      return data.accessToken as string;
    } catch {
      return null;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

export async function extFetch<T = any>(
  path: string,
  options: { method?: string; body?: unknown; auth?: boolean } = {}
): Promise<T> {
  const state = await loadExtState();
  if (!state.serverUrl) {
    throw new ExtApiError('Server URL is not configured.', 400, 'NO_SERVER');
  }

  const baseOrigin = normalizeServerUrl(state.serverUrl);
  if (!path.startsWith('/api/extension/')) {
    throw new ExtApiError('Blocked request to non-extension endpoint.', 403, 'BAD_ENDPOINT');
  }

  const doRequest = async (token?: string | null) => {
    const headers: Record<string, string> = {};
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    if (options.auth !== false && token) {
      headers.Authorization = `Bearer ${token}`;
    }
    return fetch(`${baseOrigin}${path}`, {
      method: options.method || 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      credentials: 'omit',
    });
  };

  let res: Response;
  try {
    res = await doRequest(state.accessToken);
  } catch {
    throw new ExtApiError('Server is offline or unreachable.', 0, 'OFFLINE');
  }

  if (res.status === 401 && options.auth !== false && state.refreshToken) {
    const nextToken = await refreshAccessToken(baseOrigin);
    if (nextToken) {
      res = await doRequest(nextToken);
    } else {
      throw new ExtApiError('Your session expired. Please sign in again.', 401, 'SESSION_EXPIRED');
    }
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ExtApiError(
      data?.error?.message || `Request failed (${res.status})`,
      res.status,
      data?.error?.code || 'ERROR'
    );
  }
  return data as T;
}
