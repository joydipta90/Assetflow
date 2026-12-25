import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  Check,
  CheckCheck,
  ClipboardList,
  ExternalLink,
  Home,
  Laptop,
  LogOut,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  Send,
  Server,
  Settings,
  ShieldCheck,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import {
  openOptionsPage,
  openWebTab,
  requestOriginPermission,
  sendRuntimeMessage,
  setBadge,
} from '../services/browserApi';
import {
  applyTheme,
  clearAuthSession,
  ExtSessionState,
  loadExtState,
  saveAuthSession,
  saveServerConfig,
} from '../services/storage';
import { extFetch, normalizeServerUrl, probeAssetFlowServer } from '../services/apiClient';
import { formatShortDate, formatShortTime, RolePill, Spinner, StatusPill } from '../components/ui';

type Tab = 'home' | 'assets' | 'requests' | 'chat' | 'notifications';

export default function PopupApp() {
  const [booting, setBooting] = useState(true);
  const [state, setState] = useState<ExtSessionState | null>(null);
  const [tab, setTab] = useState<Tab>('home');
  const [online, setOnline] = useState(true);
  const [toast, setToast] = useState<{ msg: string; err?: boolean } | null>(null);

  // Server Setup form
  const [serverInput, setServerInput] = useState('');
  const [serverBusy, setServerBusy] = useState(false);
  const [serverError, setServerError] = useState('');

  // Login form
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState('');

  // Dashboard
  const [dash, setDash] = useState<any>(null);
  const [dashLoading, setDashLoading] = useState(false);

  // Assets tab
  const [assetView, setAssetView] = useState<'my' | 'available' | 'all'>('my');
  const [assetSearch, setAssetSearch] = useState('');
  const [assets, setAssets] = useState<any[]>([]);
  const [assetsLoading, setAssetsLoading] = useState(false);
  const [requestAsset, setRequestAsset] = useState<any>(null);
  const [requestReason, setRequestReason] = useState('');
  const [requestBusy, setRequestBusy] = useState(false);

  // Requests & Approvals tab
  const [reqView, setReqView] = useState<'approvals' | 'mine'>('mine');
  const [requests, setRequests] = useState<any[]>([]);
  const [approvals, setApprovals] = useState<any[]>([]);
  const [reqLoading, setReqLoading] = useState(false);
  const [reviewItem, setReviewItem] = useState<any>(null);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewBusy, setReviewBusy] = useState(false);

  // Team modal-less inline view (Supervisor)
  const [showTeam, setShowTeam] = useState(false);
  const [teamMembers, setTeamMembers] = useState<any[]>([]);

  // Notifications
  const [notifications, setNotifications] = useState<any[]>([]);
  const [unreadNotifs, setUnreadNotifs] = useState(0);

  // Chat
  const [conversations, setConversations] = useState<any[]>([]);
  const [unreadChat, setUnreadChat] = useState(0);
  const [activeConv, setActiveConv] = useState<any>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [msgText, setMsgText] = useState('');
  const [contacts, setContacts] = useState<any[]>([]);
  const [pickingContact, setPickingContact] = useState(false);

  const flash = (msg: string, err = false) => {
    setToast({ msg, err });
    setTimeout(() => setToast(null), 2600);
  };

  const reloadState = useCallback(async () => {
    const s = await loadExtState();
    setState(s);
    applyTheme(s.theme);
    setServerInput(s.serverUrl || '');
    return s;
  }, []);

  useEffect(() => {
    reloadState().finally(() => setBooting(false));
  }, [reloadState]);

  const isSupOrAdmin =
    state?.user?.roleName === 'SUPERVISOR' ||
    state?.user?.roleName === 'ADMIN' ||
    state?.user?.roleName === 'SUPER_ADMIN';
  const isAdmin = state?.user?.roleName === 'ADMIN' || state?.user?.roleName === 'SUPER_ADMIN';

  const loadDashboard = useCallback(async () => {
    setDashLoading(true);
    try {
      const data = await extFetch('/api/extension/dashboard');
      setDash(data);
      setUnreadNotifs(data.unreadNotifications || 0);
      setUnreadChat(data.unreadMessages || 0);
      setBadge((data.unreadNotifications || 0) + (data.unreadMessages || 0));
      setOnline(true);
    } catch (err: any) {
      if (err.code === 'OFFLINE') setOnline(false);
      if (err.status === 401) {
        await clearAuthSession();
        await reloadState();
        flash('Session expired. Please sign in again.', true);
      }
    } finally {
      setDashLoading(false);
    }
  }, [reloadState]);

  useEffect(() => {
    if (state?.serverUrl && state?.accessToken) {
      loadDashboard();
      if (state.user?.roleName === 'SUPERVISOR') setReqView('approvals');
      if (state.user?.roleName === 'ADMIN' || state.user?.roleName === 'SUPER_ADMIN') setAssetView('all');
    }
  }, [state?.serverUrl, state?.accessToken, state?.user?.roleName, loadDashboard]);

  const loadAssets = useCallback(async () => {
    setAssetsLoading(true);
    try {
      const qs = assetSearch.trim() ? `?search=${encodeURIComponent(assetSearch.trim())}` : '';
      const path =
        assetView === 'my'
          ? '/api/extension/assets/my-assets'
          : assetView === 'available'
          ? `/api/extension/assets/available${qs}`
          : `/api/extension/assets${qs}`;
      const res = await extFetch(path);
      setAssets(res.assets || []);
      setOnline(true);
    } catch (err: any) {
      if (err.code === 'OFFLINE') setOnline(false);
      flash(err.message, true);
    } finally {
      setAssetsLoading(false);
    }
  }, [assetView, assetSearch]);

  useEffect(() => {
    if (tab === 'assets' && state?.accessToken) loadAssets();
  }, [tab, assetView, state?.accessToken, loadAssets]);

  const loadRequests = useCallback(async () => {
    setReqLoading(true);
    try {
      if (reqView === 'approvals' && isSupOrAdmin) {
        const res = await extFetch('/api/extension/approvals');
        setApprovals(res.approvals || []);
      } else {
        const res = await extFetch('/api/extension/requests?scope=mine');
        setRequests(res.requests || []);
      }
    } catch (err: any) {
      flash(err.message, true);
    } finally {
      setReqLoading(false);
    }
  }, [reqView, isSupOrAdmin]);

  useEffect(() => {
    if (tab === 'requests' && state?.accessToken) loadRequests();
  }, [tab, reqView, state?.accessToken, loadRequests]);

  const loadNotifications = useCallback(async () => {
    try {
      const res = await extFetch('/api/extension/notifications');
      setNotifications(res.notifications || []);
      setUnreadNotifs(res.unreadCount || 0);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (tab === 'notifications' && state?.accessToken) loadNotifications();
  }, [tab, state?.accessToken, loadNotifications]);

  const loadConversations = useCallback(async () => {
    try {
      const res = await extFetch('/api/extension/chat/conversations');
      const list = res.conversations || [];
      setConversations(list);
      setUnreadChat(list.reduce((s: number, c: any) => s + (c.unreadCount || 0), 0));
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (tab === 'chat' && state?.accessToken && !activeConv) loadConversations();
  }, [tab, state?.accessToken, activeConv, loadConversations]);

  const openConversation = async (conv: any) => {
    setActiveConv(conv);
    setPickingContact(false);
    try {
      const res = await extFetch(`/api/extension/chat/conversations/${conv.id}/messages`);
      setMessages(res.messages || []);
      loadConversations();
    } catch (err: any) {
      flash(err.message, true);
    }
  };

  const handleConnectServer = async (e: React.FormEvent) => {
    e.preventDefault();
    setServerError('');
    setServerBusy(true);
    try {
      const normalized = normalizeServerUrl(serverInput);
      const granted = await requestOriginPermission(normalized);
      if (!granted) {
        throw new Error('Browser permission was denied for this server origin.');
      }
      const health = await probeAssetFlowServer(normalized);
      await saveServerConfig(normalized, health.appName, health.organization);
      await reloadState();
      flash('Connected to AssetFlow server');
    } catch (err: any) {
      setServerError(err.message || 'Could not connect to server.');
    } finally {
      setServerBusy(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    setLoginBusy(true);
    try {
      const res = await extFetch('/api/extension/auth/login', {
        method: 'POST',
        body: { identifier, password, rememberMe },
        auth: false,
      });
      await saveAuthSession(res);
      setPassword('');
      await reloadState();
      flash(`Welcome, ${res.user.fullName.split(' ')[0]}`);
    } catch (err: any) {
      setLoginError(err.message || 'Sign in failed.');
    } finally {
      setLoginBusy(false);
    }
  };

  const handleLogout = async () => {
    try {
      await extFetch('/api/extension/auth/logout', { method: 'POST' });
    } catch {
      // ignore network error on logout
    }
    await clearAuthSession();
    setDash(null);
    await reloadState();
  };

  const handleSubmitRequest = async () => {
    if (!requestAsset || requestReason.trim().length < 5) return;
    setRequestBusy(true);
    try {
      const res = await extFetch('/api/extension/requests', {
        method: 'POST',
        body: {
          assetId: requestAsset.id,
          type: requestAsset.currentAssignedUserId ? 'REASSIGNMENT' : 'NEW_ASSET',
          reason: requestReason.trim(),
        },
      });
      flash(`Submitted ${res.request.referenceNumber}`);
      setRequestAsset(null);
      setRequestReason('');
      loadAssets();
      loadDashboard();
    } catch (err: any) {
      flash(err.message, true);
    } finally {
      setRequestBusy(false);
    }
  };

  const handleDecision = async (decision: 'approve' | 'reject') => {
    if (!reviewItem) return;
    setReviewBusy(true);
    try {
      await extFetch(`/api/extension/approvals/${reviewItem.id}/${decision}`, {
        method: 'POST',
        body: { comment: reviewComment.trim() || undefined },
      });
      flash(decision === 'approve' ? 'Approved & forwarded to Admin' : 'Request rejected');
      setReviewItem(null);
      setReviewComment('');
      loadRequests();
      loadDashboard();
    } catch (err: any) {
      flash(err.message, true);
    } finally {
      setReviewBusy(false);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConv || !msgText.trim()) return;
    try {
      const res = await extFetch('/api/extension/chat/messages', {
        method: 'POST',
        body: { conversationId: activeConv.id, content: msgText.trim() },
      });
      setMessages((m) => [...m, res.message]);
      setMsgText('');
      sendRuntimeMessage({ type: 'FORCE_SYNC' });
    } catch (err: any) {
      flash(err.message, true);
    }
  };

  const openContactPicker = async () => {
    setPickingContact(true);
    try {
      const res = await extFetch('/api/extension/chat/contacts');
      setContacts(res.contacts || []);
    } catch (err: any) {
      flash(err.message, true);
    }
  };

  const startDirectChat = async (contact: any) => {
    try {
      const res = await extFetch('/api/extension/chat/conversations/direct', {
        method: 'POST',
        body: { recipientId: contact.id },
      });
      openConversation({ id: res.conversationId, title: contact.fullName, subtitle: contact.role?.displayName });
    } catch (err: any) {
      flash(err.message, true);
    }
  };

  const webLink = (path: string) => {
    if (state?.serverUrl) openWebTab(`${state.serverUrl}${path}`);
  };

  const logoSrc =
    state?.organization?.logoPath && state?.serverUrl
      ? `${state.serverUrl}${state.organization.logoPath}`
      : null;

  // ---------------------------------------------------------------------------
  // Loading Boot Screen
  // ---------------------------------------------------------------------------
  if (booting) {
    return (
      <div className="popup-shell items-center justify-center bg-slate-50 dark:bg-slate-950">
        <Spinner className="h-6 w-6 text-indigo-600" />
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // Screen 1: First-Time Server URL Configuration
  // ---------------------------------------------------------------------------
  if (!state?.serverUrl) {
    return (
      <div className="popup-shell bg-slate-50 dark:bg-slate-950 p-6 justify-center">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm">
          <div className="mb-4 flex flex-col items-center text-center">
            <div className="mb-2.5 flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <h1 className="text-base font-bold">AssetFlow Companion</h1>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Connect to your self-hosted AssetFlow server to get started.
            </p>
          </div>

          <form onSubmit={handleConnectServer} className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                AssetFlow Server URL
              </label>
              <input
                type="url"
                required
                placeholder="https://assetflow.company.com"
                value={serverInput}
                onChange={(e) => setServerInput(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
              <p className="mt-1 text-[10px] text-slate-400">
                Supports HTTPS domains, internal hosts, and local IPs (e.g. http://localhost:3100).
              </p>
            </div>

            {serverError && (
              <div className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/50 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                {serverError}
              </div>
            )}

            <button
              type="submit"
              disabled={serverBusy}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60 transition-colors"
            >
              {serverBusy ? <Spinner className="h-3.5 w-3.5" /> : <Server className="h-3.5 w-3.5" />}
              {serverBusy ? 'Verifying Server...' : 'Connect to Server'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // Screen 2: Login Screen
  // ---------------------------------------------------------------------------
  if (!state.accessToken || !state.user) {
    return (
      <div className="popup-shell bg-slate-50 dark:bg-slate-950 p-6 justify-center">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm">
          <div className="mb-4 flex flex-col items-center text-center">
            {logoSrc ? (
              <img src={logoSrc} alt="Logo" className="mb-2 h-10 w-10 rounded-xl border object-contain p-0.5" />
            ) : (
              <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white font-bold text-sm">
                {(state.organization?.shortName || state.appName).slice(0, 2).toUpperCase()}
              </div>
            )}
            <h1 className="text-base font-bold">{state.appName}</h1>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[280px]">
              {state.organization?.name || state.serverUrl}
            </p>
          </div>

          <form onSubmit={handleLogin} className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-medium">Username or Email</label>
              <input
                type="text"
                required
                autoFocus
                placeholder="name@company.com"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Password</label>
              <input
                type="password"
                required
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600"
              />
              Remember login (30 days)
            </label>

            {loginError && (
              <div className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/50 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                {loginError}
              </div>
            )}

            <button
              type="submit"
              disabled={loginBusy}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
            >
              {loginBusy && <Spinner className="h-3.5 w-3.5" />}
              {loginBusy ? 'Signing in...' : 'Sign In'}
            </button>
          </form>

          <div className="mt-4 flex items-center justify-between border-t border-slate-200 dark:border-slate-800 pt-3 text-[11px] text-slate-500">
            <span className="truncate max-w-[190px] font-mono">{state.serverUrl}</span>
            <button onClick={openOptionsPage} className="font-medium text-indigo-600 dark:text-indigo-400 hover:underline">
              Change server
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // Screen 3: Authenticated Companion Shell
  // ---------------------------------------------------------------------------
  const stats = dash?.stats || {};

  return (
    <div className="popup-shell bg-slate-50 dark:bg-slate-950">
      {/* Header */}
      <header className="flex shrink-0 items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          {logoSrc ? (
            <img src={logoSrc} alt="Logo" className="h-7 w-7 rounded-lg border object-contain p-0.5 shrink-0" />
          ) : (
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white text-[11px] font-bold">
              {(state.organization?.shortName || state.appName).slice(0, 2).toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-xs font-bold">{state.user.fullName}</span>
              <span
                title={online ? 'Connected' : 'Offline'}
                className={`h-1.5 w-1.5 rounded-full shrink-0 ${online ? 'bg-emerald-500' : 'bg-rose-500'}`}
              />
            </div>
            <div className="flex items-center gap-1.5 mt-0.5">
              <RolePill role={state.user.roleName} />
            </div>
          </div>
        </div>

        <div className="flex items-center gap-0.5">
          <button
            onClick={() => setTab(tab === 'notifications' ? 'home' : 'notifications')}
            className="relative rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"
            title="Notifications"
          >
            <Bell className="h-4 w-4 text-slate-600 dark:text-slate-300" />
            {unreadNotifs > 0 && (
              <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-rose-500 ring-2 ring-white dark:ring-slate-900" />
            )}
          </button>
          <button
            onClick={openOptionsPage}
            className="rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"
            title="Settings"
          >
            <Settings className="h-4 w-4 text-slate-600 dark:text-slate-300" />
          </button>
          <button
            onClick={handleLogout}
            className="rounded-lg p-1.5 hover:bg-rose-50 dark:hover:bg-rose-950/50 text-slate-500 hover:text-rose-600"
            title="Sign out"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Offline Banner */}
      {!online && (
        <div className="flex items-center gap-2 bg-amber-500/15 px-3.5 py-1.5 text-[11px] font-medium text-amber-800 dark:text-amber-200 border-b border-amber-500/25">
          <WifiOff className="h-3.5 w-3.5" /> Server unreachable. Retrying automatically...
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div
          className={`mx-3 mt-2 rounded-lg px-3 py-1.5 text-[11px] font-medium ${
            toast.err
              ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30'
              : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
          }`}
        >
          {toast.msg}
        </div>
      )}

      {/* Scrollable Content */}
      <main className="flex-1 overflow-y-auto p-3.5 space-y-3">
        {/* ---------------- HOME TAB ---------------- */}
        {tab === 'home' && !showTeam && (
          <>
            {dashLoading && !dash ? (
              <div className="flex justify-center py-12"><Spinner className="h-5 w-5 text-indigo-600" /></div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-2.5">
                  {isAdmin ? (
                    <>
                      <div onClick={() => { setAssetView('all'); setTab('assets'); }} className="cursor-pointer rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
                        <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400">Total Assets</p>
                        <p className="mt-1 text-xl font-bold tabular-nums">{stats.totalAssets ?? 0}</p>
                      </div>
                      <div onClick={() => { setAssetView('available'); setTab('assets'); }} className="cursor-pointer rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
                        <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400">Available</p>
                        <p className="mt-1 text-xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">{stats.availableAssets ?? 0}</p>
                      </div>
                      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
                        <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400">Assigned</p>
                        <p className="mt-1 text-xl font-bold text-sky-600 dark:text-sky-400 tabular-nums">{stats.assignedAssets ?? 0}</p>
                      </div>
                      <div onClick={() => { setReqView('approvals'); setTab('requests'); }} className="cursor-pointer rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
                        <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400">Pending Req.</p>
                        <p className="mt-1 text-xl font-bold text-amber-600 dark:text-amber-400 tabular-nums">{stats.pendingRequests ?? 0}</p>
                      </div>
                    </>
                  ) : state.user.roleName === 'SUPERVISOR' ? (
                    <>
                      <div onClick={async () => { setShowTeam(true); const r = await extFetch('/api/extension/team'); setTeamMembers(r.members || []); }} className="cursor-pointer rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
                        <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400">My Team</p>
                        <p className="mt-1 text-xl font-bold tabular-nums">{stats.teamMembers ?? 0}</p>
                      </div>
                      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
                        <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400">Team Assets</p>
                        <p className="mt-1 text-xl font-bold text-sky-600 dark:text-sky-400 tabular-nums">{stats.teamAssets ?? 0}</p>
                      </div>
                      <div onClick={() => { setReqView('approvals'); setTab('requests'); }} className="cursor-pointer rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
                        <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400">Approvals</p>
                        <p className="mt-1 text-xl font-bold text-amber-600 dark:text-amber-400 tabular-nums">{stats.pendingApprovals ?? 0}</p>
                      </div>
                      <div onClick={() => { setAssetView('available'); setTab('assets'); }} className="cursor-pointer rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
                        <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400">Available</p>
                        <p className="mt-1 text-xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">{stats.availableAssets ?? 0}</p>
                      </div>
                    </>
                  ) : (
                    <>
                      <div onClick={() => { setAssetView('my'); setTab('assets'); }} className="cursor-pointer rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
                        <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400">My Assets</p>
                        <p className="mt-1 text-xl font-bold tabular-nums">{stats.myAssetsCount ?? 0}</p>
                      </div>
                      <div onClick={() => { setAssetView('available'); setTab('assets'); }} className="cursor-pointer rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
                        <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400">Available</p>
                        <p className="mt-1 text-xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">{stats.availableAssets ?? 0}</p>
                      </div>
                    </>
                  )}
                </div>

                {/* Quick Actions */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-2">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Quick Actions</p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={() => { setAssetView('available'); setTab('assets'); }}
                      className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-medium text-white hover:bg-indigo-700"
                    >
                      <Plus className="h-3.5 w-3.5" /> Request Asset
                    </button>
                    <button
                      onClick={() => webLink('/')}
                      className="flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <ExternalLink className="h-3.5 w-3.5" /> Web Portal
                    </button>
                    {isAdmin && (
                      <>
                        <button
                          onClick={() => webLink('/users')}
                          className="flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          <Users className="h-3.5 w-3.5" /> Users
                        </button>
                        <button
                          onClick={() => webLink('/deployments')}
                          className="flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          <Laptop className="h-3.5 w-3.5" /> Deployments
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Recent Notifications preview */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Recent Updates</p>
                    <button onClick={() => setTab('notifications')} className="text-[10px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline">
                      View all
                    </button>
                  </div>
                  {(dash?.recentNotifications || []).length === 0 ? (
                    <p className="py-3 text-center text-xs text-slate-400">No recent updates</p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {dash.recentNotifications.slice(0, 3).map((n: any) => (
                        <div key={n.id} className="py-2">
                          <p className="text-xs font-medium truncate">{n.title}</p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1">{n.message}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </>
        )}

        {/* Team list view (Supervisor) */}
        {tab === 'home' && showTeam && (
          <div className="space-y-2.5">
            <button onClick={() => setShowTeam(false)} className="flex items-center gap-1 text-xs font-medium text-indigo-600 dark:text-indigo-400">
              <ArrowLeft className="h-3.5 w-3.5" /> Back to Overview
            </button>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
              {teamMembers.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-400">No team members in your scope.</p>
              ) : (
                teamMembers.map((m) => (
                  <div key={m.id} className="flex items-center justify-between p-3">
                    <div>
                      <p className="text-xs font-semibold">{m.fullName}</p>
                      <p className="text-[11px] text-slate-500">{m.department?.name || m.role?.displayName}</p>
                    </div>
                    <span className="text-xs font-medium text-slate-500">{m._count?.assignedAssets ?? 0} assets</span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* ---------------- ASSETS TAB ---------------- */}
        {tab === 'assets' && !requestAsset && (
          <>
            <div className="flex gap-1 rounded-lg bg-slate-200/70 dark:bg-slate-800/80 p-1">
              {(['my', 'available', 'all'] as const).map((v) => (
                <button
                  key={v}
                  onClick={() => setAssetView(v)}
                  className={`flex-1 rounded-md py-1 text-[11px] font-medium transition-all ${
                    assetView === v
                      ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {v === 'my' ? 'My Assets' : v === 'available' ? 'Available' : 'All'}
                </button>
              ))}
            </div>

            {assetView !== 'my' && (
              <div className="flex gap-1.5">
                <div className="relative flex-1">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    value={assetSearch}
                    onChange={(e) => setAssetSearch(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && loadAssets()}
                    placeholder="Search asset name or ID..."
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-8 pr-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>
                <button
                  onClick={loadAssets}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {assetsLoading ? (
              <div className="flex justify-center py-10"><Spinner className="h-5 w-5 text-indigo-600" /></div>
            ) : assets.length === 0 ? (
              <p className="py-10 text-center text-xs text-slate-400">No assets found.</p>
            ) : (
              <div className="space-y-2">
                {assets.map((a) => {
                  const isMine = a.currentAssignedUserId === state.user?.id || assetView === 'my';
                  const canRequest = a.status === 'AVAILABLE' || (a.status === 'ASSIGNED' && !isMine);
                  return (
                    <div key={a.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold truncate">{a.name}</p>
                          <p className="text-[11px] font-mono text-indigo-600 dark:text-indigo-400">
                            {a.assetCode} <span className="font-sans text-slate-400">· {a.category?.name}</span>
                          </p>
                        </div>
                        <StatusPill status={a.status} />
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span>
                          {a.duration?.formatted
                            ? `${a.duration.formatted}`
                            : a.currentAssignedUser?.fullName
                            ? `Held by ${a.currentAssignedUser.fullName}`
                            : a.location?.name || 'Ready to deploy'}
                        </span>
                        <div className="flex items-center gap-1.5">
                          {canRequest && (
                            <button
                              onClick={() => { setRequestAsset(a); setRequestReason(''); }}
                              className="rounded-md bg-indigo-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-indigo-700"
                            >
                              {a.status === 'ASSIGNED' ? 'Reassign' : 'Request'}
                            </button>
                          )}
                          <button
                            onClick={() => webLink(`/assets/${a.id}`)}
                            className="rounded-md border border-slate-200 dark:border-slate-700 p-1 hover:bg-slate-50 dark:hover:bg-slate-800"
                            title="Open in web app"
                          >
                            <ExternalLink className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {/* Inline Request / Reassignment Form */}
        {tab === 'assets' && requestAsset && (
          <div className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <button onClick={() => setRequestAsset(null)} className="flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-foreground">
              <ArrowLeft className="h-3.5 w-3.5" /> Back
            </button>
            <div>
              <h3 className="text-sm font-bold">
                {requestAsset.currentAssignedUserId ? 'Request Reassignment' : 'Request Asset'}
              </h3>
              <p className="text-xs text-slate-500 font-mono">{requestAsset.assetCode} — {requestAsset.name}</p>
            </div>
            {requestAsset.currentAssignedUser && (
              <div className="rounded-lg bg-amber-500/10 border border-amber-500/25 p-2.5 text-[11px] text-amber-800 dark:text-amber-200">
                Currently held by <strong>{requestAsset.currentAssignedUser.fullName}</strong>.
                Supervisor approval routes to Admin for final physical handover.
              </div>
            )}
            <div>
              <label className="mb-1 block text-xs font-medium">Reason *</label>
              <textarea
                rows={4}
                placeholder="Explain why you need this asset..."
                value={requestReason}
                onChange={(e) => setRequestReason(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>
            <button
              onClick={handleSubmitRequest}
              disabled={requestBusy || requestReason.trim().length < 5}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {requestBusy && <Spinner className="h-3.5 w-3.5" />} Submit Request
            </button>
          </div>
        )}

        {/* ---------------- REQUESTS / APPROVALS TAB ---------------- */}
        {tab === 'requests' && !reviewItem && (
          <>
            {isSupOrAdmin && (
              <div className="flex gap-1 rounded-lg bg-slate-200/70 dark:bg-slate-800/80 p-1">
                <button
                  onClick={() => setReqView('approvals')}
                  className={`flex-1 rounded-md py-1 text-[11px] font-medium ${reqView === 'approvals' ? 'bg-white dark:bg-slate-950 shadow-sm' : 'text-slate-600 dark:text-slate-400'}`}
                >
                  Pending Approvals
                </button>
                <button
                  onClick={() => setReqView('mine')}
                  className={`flex-1 rounded-md py-1 text-[11px] font-medium ${reqView === 'mine' ? 'bg-white dark:bg-slate-950 shadow-sm' : 'text-slate-600 dark:text-slate-400'}`}
                >
                  My Requests
                </button>
              </div>
            )}

            {reqLoading ? (
              <div className="flex justify-center py-10"><Spinner className="h-5 w-5 text-indigo-600" /></div>
            ) : reqView === 'approvals' && isSupOrAdmin ? (
              approvals.length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-400">No pending supervisor approvals.</p>
              ) : (
                <div className="space-y-2">
                  {approvals.map((a) => (
                    <div key={a.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-xs font-semibold">{a.asset?.name}</p>
                          <p className="text-[11px] text-slate-500">
                            <span className="font-mono">{a.referenceNumber}</span> · {a.requester?.fullName}
                          </p>
                        </div>
                        <StatusPill status={a.type} />
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">{a.reason}</p>
                      <button
                        onClick={() => { setReviewItem(a); setReviewComment(''); }}
                        className="w-full rounded-lg bg-indigo-600 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                      >
                        Review Request
                      </button>
                    </div>
                  ))}
                </div>
              )
            ) : requests.length === 0 ? (
              <p className="py-10 text-center text-xs text-slate-400">No requests submitted yet.</p>
            ) : (
              <div className="space-y-2">
                {requests.map((r) => (
                  <div key={r.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold truncate">{r.asset?.name}</p>
                        <p className="text-[10px] font-mono text-slate-400">{r.referenceNumber} · {formatShortDate(r.createdAt)}</p>
                      </div>
                      <StatusPill status={r.status} />
                    </div>
                    <p className="text-[11px] text-slate-500 line-clamp-1">{r.reason}</p>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {/* Inline Approval Review */}
        {tab === 'requests' && reviewItem && (
          <div className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <button onClick={() => setReviewItem(null)} className="flex items-center gap-1 text-xs text-slate-500">
              <ArrowLeft className="h-3.5 w-3.5" /> Back
            </button>
            <div>
              <p className="text-xs font-mono text-indigo-600">{reviewItem.referenceNumber}</p>
              <h3 className="text-sm font-bold">{reviewItem.asset?.name} ({reviewItem.asset?.assetCode})</h3>
              <p className="text-xs text-slate-500 mt-0.5">Requested by {reviewItem.requester?.fullName}</p>
            </div>
            <div className="rounded-lg bg-slate-50 dark:bg-slate-950 p-2.5 text-xs">{reviewItem.reason}</div>
            <div>
              <label className="mb-1 block text-xs font-medium">Comment (optional)</label>
              <textarea
                rows={3}
                value={reviewComment}
                onChange={(e) => setReviewComment(e.target.value)}
                placeholder="Add approval or rejection note..."
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => handleDecision('reject')}
                disabled={reviewBusy}
                className="flex items-center justify-center gap-1 rounded-lg border border-rose-300 dark:border-rose-800 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
              >
                <X className="h-3.5 w-3.5" /> Reject
              </button>
              <button
                onClick={() => handleDecision('approve')}
                disabled={reviewBusy}
                className="flex items-center justify-center gap-1 rounded-lg bg-emerald-600 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <Check className="h-3.5 w-3.5" /> Approve
              </button>
            </div>
          </div>
        )}

        {/* ---------------- CHAT TAB ---------------- */}
        {tab === 'chat' && !activeConv && !pickingContact && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold">Conversations</p>
              <button onClick={openContactPicker} className="flex items-center gap-1 rounded-md bg-indigo-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-indigo-700">
                <Plus className="h-3 w-3" /> New Chat
              </button>
            </div>
            {conversations.length === 0 ? (
              <p className="py-10 text-center text-xs text-slate-400">No conversations yet.</p>
            ) : (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
                {conversations.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => openConversation(c)}
                    className="flex w-full items-center justify-between gap-2 p-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold truncate">{c.title}</p>
                      <p className="text-[11px] text-slate-500 truncate">{c.lastMessage?.content || c.subtitle}</p>
                    </div>
                    {c.unreadCount > 0 && (
                      <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-indigo-600 px-1.5 text-[10px] font-semibold text-white">
                        {c.unreadCount}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'chat' && pickingContact && (
          <div className="space-y-2.5">
            <button onClick={() => setPickingContact(false)} className="flex items-center gap-1 text-xs text-slate-500">
              <ArrowLeft className="h-3.5 w-3.5" /> Back
            </button>
            <p className="text-[11px] text-slate-500">Authorized contacts per organization messaging policy:</p>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
              {contacts.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-400">No contacts available.</p>
              ) : (
                contacts.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => startDirectChat(c)}
                    className="flex w-full items-center justify-between p-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <div>
                      <p className="text-xs font-semibold">{c.fullName}</p>
                      <p className="text-[10px] text-slate-500">{c.role?.displayName}</p>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        )}

        {tab === 'chat' && activeConv && (
          <div className="flex h-full flex-col">
            <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
              <button onClick={() => setActiveConv(null)} className="flex items-center gap-1.5 text-xs font-semibold">
                <ArrowLeft className="h-3.5 w-3.5" /> {activeConv.title}
              </button>
              <button onClick={() => webLink(`/messages?c=${activeConv.id}`)} className="text-[10px] text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1">
                Full chat <ExternalLink className="h-3 w-3" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto py-3 space-y-2">
              {messages.map((m) => {
                const mine = m.senderId === state.user?.id;
                return (
                  <div key={m.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                    <div
                      className={`max-w-[82%] rounded-xl px-3 py-1.5 text-xs ${
                        mine ? 'bg-indigo-600 text-white' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      {m.content}
                    </div>
                    <span className="mt-0.5 text-[9px] text-slate-400">{formatShortTime(m.createdAt)}</span>
                  </div>
                );
              })}
            </div>
            <form onSubmit={handleSendMessage} className="flex gap-1.5 pt-2 border-t border-slate-200 dark:border-slate-800">
              <input
                value={msgText}
                onChange={(e) => setMsgText(e.target.value)}
                placeholder="Type a reply..."
                className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
              <button type="submit" disabled={!msgText.trim()} className="rounded-lg bg-indigo-600 p-2 text-white hover:bg-indigo-700 disabled:opacity-50">
                <Send className="h-3.5 w-3.5" />
              </button>
            </form>
          </div>
        )}

        {/* ---------------- NOTIFICATIONS TAB ---------------- */}
        {tab === 'notifications' && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold">Notifications</p>
              {unreadNotifs > 0 && (
                <button
                  onClick={async () => {
                    await extFetch('/api/extension/notifications/read-all', { method: 'POST' });
                    setUnreadNotifs(0);
                    setNotifications((p) => p.map((n) => ({ ...n, isRead: true })));
                    setBadge(unreadChat);
                  }}
                  className="flex items-center gap-1 text-[11px] font-medium text-indigo-600 dark:text-indigo-400"
                >
                  <CheckCheck className="h-3.5 w-3.5" /> Mark all read
                </button>
              )}
            </div>
            {notifications.length === 0 ? (
              <p className="py-10 text-center text-xs text-slate-400">No notifications yet.</p>
            ) : (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
                {notifications.map((n) => (
                  <div
                    key={n.id}
                    onClick={async () => {
                      if (!n.isRead) {
                        await extFetch(`/api/extension/notifications/${n.id}/read`, { method: 'PATCH' });
                        setUnreadNotifs((c) => Math.max(0, c - 1));
                        setNotifications((p) => p.map((x) => (x.id === n.id ? { ...x, isRead: true } : x)));
                      }
                      if (n.link) webLink(n.link);
                    }}
                    className={`cursor-pointer p-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 ${!n.isRead ? 'bg-indigo-50/60 dark:bg-indigo-950/25' : ''}`}
                  >
                    <p className="text-xs font-semibold">{n.title}</p>
                    <p className="mt-0.5 text-[11px] text-slate-500">{n.message}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Bottom Navigation */}
      <nav className="grid shrink-0 grid-cols-4 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        {(
          [
            { key: 'home', label: 'Home', icon: Home },
            { key: 'assets', label: 'Assets', icon: Laptop },
            { key: 'requests', label: isSupOrAdmin ? 'Approvals' : 'Requests', icon: ClipboardList },
            { key: 'chat', label: 'Chat', icon: MessageSquare, badge: unreadChat },
          ] as const
        ).map((item) => {
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              onClick={() => { setTab(item.key); setShowTeam(false); setRequestAsset(null); setReviewItem(null); }}
              className={`relative flex flex-col items-center gap-0.5 py-2 text-[10px] font-medium transition-colors ${
                active ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <item.icon className="h-4 w-4" />
              <span>{item.label}</span>
              {'badge' in item && item.badge && item.badge > 0 ? (
                <span className="absolute right-5 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-indigo-600 px-1 text-[9px] font-bold text-white">
                  {item.badge}
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
