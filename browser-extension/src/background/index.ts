/**
 * Cross-browser background script / MV3 service worker.
 * Uses browser.alarms for resilient notification & badge synchronization
 * across both Chromium service workers and Firefox background scripts.
 */
import { createBrowserNotification, extApi, openWebTab, setBadge, storageSet } from '../services/browserApi';
import { extFetch } from '../services/apiClient';
import { loadExtState } from '../services/storage';

const SYNC_ALARM_NAME = 'assetflow-sync-notifications';

// Map notificationId -> target URL path
const notifLinks = new Map<string, string>();

async function syncNotifications(): Promise<void> {
  try {
    const state = await loadExtState();
    if (!state.serverUrl || !state.accessToken) {
      setBadge(0);
      return;
    }

    const [notifData, convData] = await Promise.all([
      extFetch<{ notifications: any[]; unreadCount: number }>('/api/extension/notifications'),
      extFetch<{ conversations: Array<{ unreadCount: number }> }>('/api/extension/chat/conversations').catch(() => ({
        conversations: [],
      })),
    ]);

    const chatUnread = (convData.conversations || []).reduce((acc, c) => acc + (c.unreadCount || 0), 0);
    const totalUnread = (notifData.unreadCount || 0) + chatUnread;
    setBadge(totalUnread);

    const seenSet = new Set(state.seenNotificationIds || []);
    const isFirstSync = seenSet.size === 0;
    const notifications = notifData.notifications || [];

    for (const n of notifications) {
      if (!seenSet.has(n.id)) {
        seenSet.add(n.id);
        // Only trigger native OS alerts for newly arrived unread notifications after initial sync
        if (!isFirstSync && !n.isRead && state.notificationsEnabled) {
          const id = `af-${n.id}`;
          if (n.link) notifLinks.set(id, `${state.serverUrl}${n.link}`);
          createBrowserNotification(id, n.title || 'AssetFlow', n.message || '');
        }
      }
    }

    const trimmed = Array.from(seenSet).slice(-100);
    await storageSet({ seenNotificationIds: trimmed });
  } catch {
    // Server temporarily unreachable or session expired — silently retry next tick
  }
}

function scheduleSync(): void {
  if (!extApi?.alarms) return;
  extApi.alarms.clear(SYNC_ALARM_NAME, () => {
    extApi.alarms.create(SYNC_ALARM_NAME, { periodInMinutes: 1 });
  });
}

extApi?.runtime?.onInstalled?.addListener(() => {
  scheduleSync();
  syncNotifications();
});

extApi?.runtime?.onStartup?.addListener(() => {
  scheduleSync();
  syncNotifications();
});

extApi?.alarms?.onAlarm?.addListener((alarm: { name: string }) => {
  if (alarm?.name === SYNC_ALARM_NAME) {
    syncNotifications();
  }
});

extApi?.notifications?.onClicked?.addListener(async (notifId: string) => {
  const link = notifLinks.get(notifId);
  if (link) {
    await openWebTab(link);
    return;
  }
  const state = await loadExtState();
  if (state.serverUrl) await openWebTab(`${state.serverUrl}/notifications`);
});

extApi?.runtime?.onMessage?.addListener((msg: { type?: string; authenticated?: boolean }) => {
  if (msg?.type === 'AUTH_CHANGED') {
    if (msg.authenticated) {
      scheduleSync();
      syncNotifications();
    } else {
      setBadge(0);
    }
  }
  if (msg?.type === 'SERVER_CHANGED') {
    notifLinks.clear();
    setBadge(0);
  }
  if (msg?.type === 'FORCE_SYNC') {
    syncNotifications();
  }
});

// Run initial check when worker wakes
scheduleSync();
syncNotifications();
