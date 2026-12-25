/**
 * Unified cross-browser WebExtensions wrapper for Chrome, Chromium, Edge, and Firefox.
 * Always prefers standard `globalThis.browser` promise API when available (Firefox),
 * with clean fallback to `globalThis.chrome`.
 */

const rawApi: any =
  typeof (globalThis as any).browser !== 'undefined'
    ? (globalThis as any).browser
    : (globalThis as any).chrome;

export const isFirefox = typeof (globalThis as any).browser !== 'undefined';

export async function storageGet<T = Record<string, any>>(keys: string[]): Promise<T> {
  if (!rawApi?.storage?.local) return {} as T;
  if (isFirefox) return rawApi.storage.local.get(keys);
  return new Promise((resolve) => rawApi.storage.local.get(keys, (res: T) => resolve(res || ({} as T))));
}

export async function storageSet(items: Record<string, any>): Promise<void> {
  if (!rawApi?.storage?.local) return;
  if (isFirefox) return rawApi.storage.local.set(items);
  return new Promise((resolve) => rawApi.storage.local.set(items, () => resolve()));
}

export async function storageRemove(keys: string[]): Promise<void> {
  if (!rawApi?.storage?.local) return;
  if (isFirefox) return rawApi.storage.local.remove(keys);
  return new Promise((resolve) => rawApi.storage.local.remove(keys, () => resolve()));
}

export async function requestOriginPermission(originUrl: string): Promise<boolean> {
  try {
    const parsed = new URL(originUrl);
    const originPattern = `${parsed.protocol}//${parsed.host}/*`;
    if (!rawApi?.permissions?.request) return true;
    if (isFirefox) {
      return await rawApi.permissions.request({ origins: [originPattern] });
    }
    return await new Promise<boolean>((resolve) => {
      rawApi.permissions.request({ origins: [originPattern] }, (granted: boolean) => resolve(Boolean(granted)));
    });
  } catch {
    return false;
  }
}

export async function openWebTab(url: string): Promise<void> {
  if (!/^https?:\/\//i.test(url)) return;
  if (rawApi?.tabs?.create) {
    await rawApi.tabs.create({ url });
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

export function openOptionsPage(): void {
  if (rawApi?.runtime?.openOptionsPage) {
    rawApi.runtime.openOptionsPage();
  }
}

export function setBadge(count: number): void {
  const actionApi = rawApi?.action || rawApi?.browserAction;
  if (!actionApi) return;
  const text = count > 0 ? (count > 99 ? '99+' : String(count)) : '';
  actionApi.setBadgeText?.({ text });
  actionApi.setBadgeBackgroundColor?.({ color: '#4f46e5' });
}

export function createBrowserNotification(id: string, title: string, message: string): void {
  if (!rawApi?.notifications?.create) return;
  const iconUrl = rawApi.runtime?.getURL?.('icons/icon-128.png') || '';
  rawApi.notifications.create(id, {
    type: 'basic',
    iconUrl,
    title,
    message,
  });
}

export function sendRuntimeMessage(message: Record<string, any>): void {
  try {
    rawApi?.runtime?.sendMessage?.(message);
  } catch {
    // Background worker might be asleep
  }
}

export const extApi = rawApi;
