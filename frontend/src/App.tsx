import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { Loader2 } from 'lucide-react';

import { ThemeProvider } from '@/context/ThemeContext';
import { OrgProvider, useOrg } from '@/context/OrgContext';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { SocketProvider } from '@/context/SocketContext';
import { AppShell } from '@/components/layout/AppShell';

import SetupWizard from '@/pages/SetupWizard';
import Login from '@/pages/Login';
import Dashboard from '@/pages/Dashboard';
import Assets from '@/pages/Assets';
import AssetDetail from '@/pages/AssetDetail';
import Requests from '@/pages/Requests';
import Deployments from '@/pages/Deployments';
import Messages from '@/pages/Messages';
import Users from '@/pages/Users';
import Organization from '@/pages/Organization';
import Reports from '@/pages/Reports';
import AuditLogs from '@/pages/AuditLogs';
import Settings from '@/pages/Settings';
import Notifications from '@/pages/Notifications';
import Profile from '@/pages/Profile';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function FullScreenLoader() {
  return (
    <div className="flex h-screen w-full items-center justify-center bg-background">
      <div className="flex flex-col items-center gap-3 text-muted-foreground">
        <Loader2 className="h-7 w-7 animate-spin text-primary" />
        <p className="text-sm font-medium">Loading AssetFlow...</p>
      </div>
    </div>
  );
}

function AppRoutes() {
  const { loading: orgLoading, setupCompleted } = useOrg();
  const { user, loading: authLoading } = useAuth();

  if (orgLoading || authLoading) {
    return <FullScreenLoader />;
  }

  // First-time installation: strictly redirect EVERYTHING to Setup Wizard
  if (!setupCompleted) {
    return (
      <Routes>
        <Route path="/setup" element={<SetupWizard />} />
        <Route path="*" element={<Navigate to="/setup" replace />} />
      </Routes>
    );
  }

  // Unauthenticated: show Login page only (setup is locked forever)
  if (!user) {
    return (
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/assets" element={<Assets />} />
        <Route path="/assets/:id" element={<AssetDetail />} />
        <Route path="/requests" element={<Requests />} />
        <Route path="/deployments" element={<Deployments />} />
        <Route path="/messages" element={<Messages />} />
        <Route path="/users" element={<Users />} />
        <Route path="/organization" element={<Organization />} />
        <Route path="/reports" element={<Reports />} />
        <Route path="/audit-logs" element={<AuditLogs />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/notifications" element={<Notifications />} />
        <Route path="/profile" element={<Profile />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AppShell>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <BrowserRouter>
          <OrgProvider>
            <AuthProvider>
              <SocketProvider>
                <AppRoutes />
                <Toaster position="top-right" richColors closeButton />
              </SocketProvider>
            </AuthProvider>
          </OrgProvider>
        </BrowserRouter>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
