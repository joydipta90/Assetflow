import React, { useEffect, useState } from 'react';
import { Bell, CheckCircle2, LogOut, Server, ShieldCheck } from 'lucide-react';
import {
  applyTheme,
  clearAuthSession,
  ExtSessionState,
  loadExtState,
  savePreferences,
  saveServerConfig,
  ThemePref,
} from '../services/storage';
import { extFetch, normalizeServerUrl, probeAssetFlowServer } from '../services/apiClient';
import { requestOriginPermission } from '../services/browserApi';
import { Spinner } from '../components/ui';

export default function OptionsApp() {
  const [state, setState] = useState<ExtSessionState | null>(null);
  const [serverInput, setServerInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ msg: string; err?: boolean } | null>(null);

  const reload = async () => {
    const s = await loadExtState();
    setState(s);
    setServerInput(s.serverUrl || '');
    applyTheme(s.theme);
  };

  useEffect(() => {
    reload();
  }, []);

  const handleSaveServer = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setStatus(null);
    try {
      const normalized = normalizeServerUrl(serverInput);
      const granted = await requestOriginPermission(normalized);
      if (!granted) throw new Error('Browser permission denied for this origin.');
      const health = await probeAssetFlowServer(normalized);
      // saveServerConfig automatically clears existing tokens and disconnects background sync
      await saveServerConfig(normalized, health.appName, health.organization);
      await reload();
      setStatus({ msg: 'Server URL updated. Previous credentials cleared — please sign in again.' });
    } catch (err: any) {
      setStatus({ msg: err.message, err: true });
    } finally {
      setBusy(false);
    }
  };

  const handleTheme = async (theme: ThemePref) => {
    await savePreferences({ theme });
    applyTheme(theme);
    setState((s) => (s ? { ...s, theme } : s));
  };

  const handleNotifToggle = async (enabled: boolean) => {
    await savePreferences({ notificationsEnabled: enabled });
    setState((s) => (s ? { ...s, notificationsEnabled: enabled } : s));
  };

  const handleLogout = async () => {
    try {
      await extFetch('/api/extension/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    await clearAuthSession();
    await reload();
    setStatus({ msg: 'Signed out cleanly.' });
  };

  if (!state) return null;

  return (
    <div className="mx-auto max-w-xl px-4 py-10 space-y-6">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
          <ShieldCheck className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-xl font-bold tracking-tight">AssetFlow Companion Settings</h1>
          <p className="text-xs text-slate-500">Configure your self-hosted AssetFlow connection and preferences.</p>
        </div>
      </div>

      {status && (
        <div
          className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-medium ${
            status.err
              ? 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300'
              : 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300'
          }`}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" /> {status.msg}
        </div>
      )}

      {/* Server URL */}
      <form onSubmit={handleSaveServer} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 shadow-sm">
        <div className="flex items-center gap-2">
          <Server className="h-4 w-4 text-indigo-600" />
          <h2 className="text-sm font-semibold">AssetFlow Server URL</h2>
        </div>
        <p className="text-xs text-slate-500">
          Changing the server URL immediately clears stored credentials, resets notification badges, and requires re-authentication.
        </p>
        <input
          type="url"
          required
          value={serverInput}
          onChange={(e) => setServerInput(e.target.value)}
          placeholder="https://assetflow.company.com"
          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
        />
        <button
          type="submit"
          disabled={busy}
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
        >
          {busy && <Spinner className="h-3.5 w-3.5" />}
          Verify & Save Server URL
        </button>
      </form>

      {/* Preferences */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 shadow-sm">
        <h2 className="text-sm font-semibold">Preferences</h2>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Bell className="h-4 w-4 text-slate-500" />
            <div>
              <p className="text-xs font-medium">Browser Notifications</p>
              <p className="text-[11px] text-slate-500">Show native alerts for approvals, allocations, and chat messages.</p>
            </div>
          </div>
          <input
            type="checkbox"
            checked={state.notificationsEnabled}
            onChange={(e) => handleNotifToggle(e.target.checked)}
            className="h-4 w-4 rounded text-indigo-600"
          />
        </div>

        <div className="flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-4">
          <div>
            <p className="text-xs font-medium">Appearance</p>
            <p className="text-[11px] text-slate-500">Theme for popup and settings page.</p>
          </div>
          <select
            value={state.theme}
            onChange={(e) => handleTheme(e.target.value as ThemePref)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs"
          >
            <option value="system">System Default</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </div>
      </div>

      {/* Session */}
      {state.user && (
        <div className="flex items-center justify-between rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm">
          <div>
            <p className="text-sm font-semibold">{state.user.fullName}</p>
            <p className="text-xs text-slate-500">{state.user.email} · {state.user.roleDisplayName}</p>
          </div>
          <button
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 dark:border-rose-900 px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
          >
            <LogOut className="h-3.5 w-3.5" /> Sign Out
          </button>
        </div>
      )}
    </div>
  );
}
