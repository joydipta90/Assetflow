import { sendRuntimeMessage, setBadge, storageGet, storageRemove, storageSet } from './browserApi';

export type ThemePref = 'light' | 'dark' | 'system';

export interface ExtUser {
  id: string;
  fullName: string;
  username: string;
  email: string;
  roleName: 'SUPER_ADMIN' | 'ADMIN' | 'SUPERVISOR' | 'EMPLOYEE';
  roleDisplayName: string;
  monitoringMode: 'GLOBAL' | 'RESTRICTED' | 'DISABLED';
  avatarPath?: string | null;
  permissions: string[];
}

export interface ExtOrgInfo {
  name: string;
  shortName: string;
  logoPath: string | null;
}

export interface ExtSessionState {
  serverUrl: string | null;
  appName: string;
  organization: ExtOrgInfo | null;
  accessToken: string | null;
  accessExpiresAt: string | null;
  refreshToken: string | null;
  refreshExpiresAt: string | null;
  user: ExtUser | null;
  theme: ThemePref;
  notificationsEnabled: boolean;
  seenNotificationIds: string[];
}

const KEYS = [
  'serverUrl',
  'appName',
  'organization',
  'accessToken',
  'accessExpiresAt',
  'refreshToken',
  'refreshExpiresAt',
  'user',
  'theme',
  'notificationsEnabled',
  'seenNotificationIds',
];

export async function loadExtState(): Promise<ExtSessionState> {
  const data = await storageGet<Partial<ExtSessionState>>(KEYS);
  return {
    serverUrl: data.serverUrl || null,
    appName: data.appName || 'AssetFlow',
    organization: data.organization || null,
    accessToken: data.accessToken || null,
    accessExpiresAt: data.accessExpiresAt || null,
    refreshToken: data.refreshToken || null,
    refreshExpiresAt: data.refreshExpiresAt || null,
    user: data.user || null,
    theme: data.theme || 'system',
    notificationsEnabled: data.notificationsEnabled !== false,
    seenNotificationIds: Array.isArray(data.seenNotificationIds) ? data.seenNotificationIds : [],
  };
}

export async function saveServerConfig(serverUrl: string, appName: string, organization: ExtOrgInfo | null) {
  // Always clear prior auth credentials when server URL changes
  await clearAuthSession();
  await storageSet({
    serverUrl,
    appName: appName || 'AssetFlow',
    organization: organization || null,
  });
  sendRuntimeMessage({ type: 'SERVER_CHANGED' });
}

export async function saveAuthSession(payload: {
  accessToken: string;
  accessExpiresAt: string;
  refreshToken: string;
  refreshExpiresAt: string;
  user: ExtUser;
  appName?: string;
  organization?: ExtOrgInfo | null;
}) {
  await storageSet({
    accessToken: payload.accessToken,
    accessExpiresAt: payload.accessExpiresAt,
    refreshToken: payload.refreshToken,
    refreshExpiresAt: payload.refreshExpiresAt,
    user: payload.user,
    ...(payload.appName ? { appName: payload.appName } : {}),
    ...(payload.organization !== undefined ? { organization: payload.organization } : {}),
  });
  sendRuntimeMessage({ type: 'AUTH_CHANGED', authenticated: true });
}

export async function clearAuthSession() {
  await storageRemove([
    'accessToken',
    'accessExpiresAt',
    'refreshToken',
    'refreshExpiresAt',
    'user',
    'seenNotificationIds',
  ]);
  setBadge(0);
  sendRuntimeMessage({ type: 'AUTH_CHANGED', authenticated: false });
}

export async function savePreferences(prefs: { theme?: ThemePref; notificationsEnabled?: boolean }) {
  await storageSet(prefs);
}

export function applyTheme(theme: ThemePref) {
  const isDark =
    theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', isDark);
}
