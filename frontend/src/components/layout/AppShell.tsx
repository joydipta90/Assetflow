import React, { useEffect, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  Bell,
  Building2,
  ClipboardList,
  FileClock,
  Laptop,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Sun,
  User,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useOrg } from '@/context/OrgContext';
import { useTheme } from '@/context/ThemeContext';
import { useSocket } from '@/context/SocketContext';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { formatRelative } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { UserAvatar } from '@/components/ui/avatar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { RoleBadge } from '@/components/common/StatusBadge';

interface NavItem {
  to: string;
  label: string;
  icon: React.ElementType;
  badge?: number;
  show: boolean;
}

const ROUTE_TITLES: Record<string, string> = {
  '/': 'Dashboard',
  '/assets': 'Asset Inventory',
  '/requests': 'Asset Requests',
  '/deployments': 'Deployment Monitor',
  '/messages': 'Messages',
  '/users': 'Users & Access',
  '/organization': 'Organization',
  '/reports': 'Reports & Exports',
  '/audit-logs': 'Audit Logs',
  '/settings': 'System Settings',
  '/notifications': 'Notifications',
  '/profile': 'My Profile',
};

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, logout, hasPermission, isAdmin, isSupervisor } = useAuth();
  const { appName, organization } = useOrg();
  const { theme, setTheme } = useTheme();
  const { unreadNotifications, unreadMessages, setUnreadNotifications, connected } = useSocket();
  const location = useLocation();
  const navigate = useNavigate();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [recentNotifs, setRecentNotifs] = useState<any[]>([]);

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  const loadRecentNotifs = async () => {
    try {
      const data = await api.get('/api/notifications?limit=6');
      setRecentNotifs(data.items || []);
      setUnreadNotifications(data.unreadCount || 0);
    } catch {
      // ignore
    }
  };

  const handleMarkAllRead = async () => {
    await api.post('/api/notifications/read-all');
    setUnreadNotifications(0);
    setRecentNotifs((prev) => prev.map((n) => ({ ...n, isRead: true })));
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const mainNav: NavItem[] = [
    { to: '/', label: 'Dashboard', icon: LayoutDashboard, show: true },
    { to: '/assets', label: 'Assets', icon: Laptop, show: true },
    { to: '/requests', label: 'Requests', icon: ClipboardList, show: true },
    { to: '/deployments', label: 'Deployments', icon: Activity, show: true },
    { to: '/messages', label: 'Messages', icon: MessageSquare, badge: unreadMessages, show: true },
  ];

  const adminNav: NavItem[] = [
    { to: '/users', label: 'Users & Scopes', icon: Users, show: hasPermission('users.view') },
    { to: '/organization', label: 'Organization', icon: Building2, show: hasPermission('org.manage') },
    { to: '/reports', label: 'Reports', icon: BarChart3, show: hasPermission('reports.view') },
    { to: '/audit-logs', label: 'Audit Logs', icon: FileClock, show: hasPermission('audit.view') },
    { to: '/settings', label: 'Settings', icon: Settings, show: hasPermission('system.settings') || isAdmin },
  ];

  const pageTitle =
    location.pathname.startsWith('/assets/') && location.pathname !== '/assets'
      ? 'Asset Details'
      : ROUTE_TITLES[location.pathname] || 'AssetFlow';

  const renderSidebarContent = (isMobile = false) => (
    <div className="flex h-full flex-col">
      {/* Brand header */}
      <div className={cn('flex h-14 items-center border-b border-sidebar-border px-4', collapsed && !isMobile && 'justify-center px-2')}>
        <Link to="/" className="flex items-center gap-2.5 min-w-0">
          {organization?.logoPath ? (
            <img
              src={organization.logoPath}
              alt={organization.shortName}
              className="h-7 w-7 rounded-md object-contain bg-background border shrink-0"
            />
          ) : (
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground text-xs font-bold shadow-sm">
              {(organization?.shortName || appName).slice(0, 2).toUpperCase()}
            </div>
          )}
          {(!collapsed || isMobile) && (
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold tracking-tight leading-none">{appName}</div>
              {organization?.name && (
                <div className="truncate text-[11px] text-muted-foreground mt-0.5">{organization.name}</div>
              )}
            </div>
          )}
        </Link>
        {isMobile && (
          <Button variant="ghost" size="icon-sm" className="ml-auto" onClick={() => setMobileOpen(false)}>
            <X className="h-4 w-4" />
          </Button>
        )}
      </div>

      {/* Navigation */}
      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
        <div className="space-y-1">
          {(!collapsed || isMobile) && (
            <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/80">
              Workspace
            </p>
          )}
          {mainNav
            .filter((n) => n.show)
            .map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors',
                    collapsed && !isMobile && 'justify-center px-2',
                    isActive
                      ? 'bg-primary/10 text-primary'
                      : 'text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground'
                  )
                }
              >
                <item.icon className="h-4 w-4 shrink-0" />
                {(!collapsed || isMobile) && <span className="truncate flex-1">{item.label}</span>}
                {(!collapsed || isMobile) && item.badge && item.badge > 0 ? (
                  <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[10px] font-semibold text-primary-foreground">
                    {item.badge > 99 ? '99+' : item.badge}
                  </span>
                ) : null}
              </NavLink>
            ))}
        </div>

        {adminNav.some((n) => n.show) && (
          <div className="space-y-1">
            {(!collapsed || isMobile) && (
              <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/80">
                {isSupervisor && !isAdmin ? 'Monitoring' : 'Administration'}
              </p>
            )}
            {adminNav
              .filter((n) => n.show)
              .map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    cn(
                      'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors',
                      collapsed && !isMobile && 'justify-center px-2',
                      isActive
                        ? 'bg-primary/10 text-primary'
                        : 'text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground'
                    )
                  }
                >
                  <item.icon className="h-4 w-4 shrink-0" />
                  {(!collapsed || isMobile) && <span className="truncate flex-1">{item.label}</span>}
                </NavLink>
              ))}
          </div>
        )}
      </div>

      {/* Footer collapse button + status */}
      <div className="border-t border-sidebar-border p-3">
        <div className={cn('flex items-center gap-2', collapsed && !isMobile ? 'justify-center' : 'justify-between')}>
          {(!collapsed || isMobile) && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground px-1">
              <span className={cn('h-2 w-2 rounded-full', connected ? 'bg-emerald-500' : 'bg-amber-400')} />
              <span>{connected ? 'Live' : 'Syncing...'}</span>
            </div>
          )}
          {!isMobile && (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => setCollapsed((c) => !c)}
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            </Button>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          'hidden md:block shrink-0 border-r border-sidebar-border bg-sidebar transition-all duration-200',
          collapsed ? 'w-[68px]' : 'w-[248px]'
        )}
      >
        {renderSidebarContent(false)}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div className="fixed inset-0 bg-black/50" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 h-full w-[260px] bg-sidebar shadow-2xl">
            {renderSidebarContent(true)}
          </aside>
        </div>
      )}

      {/* Main content area */}
      <div className="flex flex-1 flex-col min-w-0 overflow-hidden">
        {/* Topbar */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b bg-background/95 px-4 md:px-6 backdrop-blur supports-[backdrop-filter]:bg-background/80">
          <div className="flex items-center gap-3 min-w-0">
            <Button variant="ghost" size="icon-sm" className="md:hidden" onClick={() => setMobileOpen(true)}>
              <Menu className="h-5 w-5" />
            </Button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-muted-foreground truncate">
                {organization?.shortName || appName}
              </span>
              <span className="hidden sm:inline text-muted-foreground/50">/</span>
              <span className="font-semibold truncate">{pageTitle}</span>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {/* Theme toggle */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" title="Switch theme">
                  {theme === 'dark' ? (
                    <Moon className="h-4 w-4" />
                  ) : theme === 'light' ? (
                    <Sun className="h-4 w-4" />
                  ) : (
                    <Monitor className="h-4 w-4" />
                  )}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-36">
                <DropdownMenuItem onClick={() => setTheme('light')}>
                  <Sun className="h-4 w-4" /> Light
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setTheme('dark')}>
                  <Moon className="h-4 w-4" /> Dark
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setTheme('system')}>
                  <Monitor className="h-4 w-4" /> System
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            {/* Notifications popover */}
            <Popover
              open={notifOpen}
              onOpenChange={(open) => {
                setNotifOpen(open);
                if (open) loadRecentNotifs();
              }}
            >
              <PopoverTrigger asChild>
                <Button variant="ghost" size="icon-sm" className="relative" title="Notifications">
                  <Bell className="h-4 w-4" />
                  {unreadNotifications > 0 && (
                    <span className="absolute right-1 top-1 flex h-2 w-2 rounded-full bg-rose-500 ring-2 ring-background" />
                  )}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-80 sm:w-96 overflow-hidden">
                <div className="flex items-center justify-between border-b px-4 py-3">
                  <span className="text-sm font-semibold">Notifications</span>
                  {unreadNotifications > 0 && (
                    <button
                      onClick={handleMarkAllRead}
                      className="text-xs font-medium text-primary hover:underline"
                    >
                      Mark all read
                    </button>
                  )}
                </div>
                <div className="max-h-80 overflow-y-auto divide-y">
                  {recentNotifs.length === 0 ? (
                    <div className="px-4 py-8 text-center text-sm text-muted-foreground">
                      No notifications yet
                    </div>
                  ) : (
                    recentNotifs.map((n) => (
                      <div
                        key={n.id}
                        onClick={async () => {
                          if (!n.isRead) {
                            await api.patch(`/api/notifications/${n.id}/read`);
                            setUnreadNotifications((c) => Math.max(0, c - 1));
                            setRecentNotifs((prev) =>
                              prev.map((x) => (x.id === n.id ? { ...x, isRead: true } : x))
                            );
                          }
                          setNotifOpen(false);
                          if (n.link) navigate(n.link);
                        }}
                        className={cn(
                          'cursor-pointer px-4 py-3 text-sm transition-colors hover:bg-muted/50',
                          !n.isRead && 'bg-primary/5'
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-medium leading-snug">{n.title}</span>
                          {!n.isRead && <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />}
                        </div>
                        <p className="mt-0.5 text-xs text-muted-foreground line-clamp-2">{n.message}</p>
                        <p className="mt-1 text-[11px] text-muted-foreground/70">{formatRelative(n.createdAt)}</p>
                      </div>
                    ))
                  )}
                </div>
                <div className="border-t p-2 text-center">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="w-full text-xs"
                    onClick={() => {
                      setNotifOpen(false);
                      navigate('/notifications');
                    }}
                  >
                    View all notifications
                  </Button>
                </div>
              </PopoverContent>
            </Popover>

            {/* User Menu */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="ml-1 flex items-center gap-2 rounded-full p-0.5 pr-2 hover:bg-muted transition-colors">
                  <UserAvatar name={user?.fullName} src={user?.avatarPath} size="sm" online={connected} />
                  <span className="hidden lg:inline text-sm font-medium max-w-[120px] truncate">
                    {user?.fullName}
                  </span>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel className="font-normal">
                  <div className="flex flex-col space-y-1.5">
                    <p className="text-sm font-semibold leading-none">{user?.fullName}</p>
                    <p className="text-xs text-muted-foreground truncate">{user?.email}</p>
                    {user?.roleName && (
                      <div className="pt-0.5">
                        <RoleBadge role={user.roleName} />
                      </div>
                    )}
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => navigate('/profile')}>
                  <User className="h-4 w-4" /> My Profile
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => navigate('/notifications')}>
                  <Bell className="h-4 w-4" /> Notifications
                </DropdownMenuItem>
                {hasPermission('system.settings') && (
                  <DropdownMenuItem onClick={() => navigate('/settings')}>
                    <Settings className="h-4 w-4" /> System Settings
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={handleLogout} className="text-destructive focus:text-destructive">
                  <LogOut className="h-4 w-4" /> Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        {/* Scrollable page body */}
        <main className="flex-1 overflow-y-auto">
          <div className="mx-auto max-w-[1440px] px-4 py-6 md:px-6 lg:px-8 animate-fade-in">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
