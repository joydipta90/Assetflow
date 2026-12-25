import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { KeyRound, LogOut, Monitor, Upload } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { useTheme, Theme } from '@/context/ThemeContext';
import { formatDateTime } from '@/lib/format';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { UserAvatar } from '@/components/ui/avatar';
import { RoleBadge } from '@/components/common/StatusBadge';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

export default function Profile() {
  const { user, refreshUser } = useAuth();
  const { theme, setTheme } = useTheme();
  const qc = useQueryClient();

  const [fullName, setFullName] = useState(user?.fullName || '');
  const [jobTitle, setJobTitle] = useState(user?.jobTitle || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [pwd, setPwd] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });

  const { data: sessionsData } = useQuery({
    queryKey: ['my-sessions'],
    queryFn: () => api.get('/api/auth/sessions'),
  });

  const updateProfile = useMutation({
    mutationFn: () => api.patch('/api/auth/profile', { fullName, jobTitle, phone, themePreference: theme }),
    onSuccess: async () => {
      await refreshUser();
      toast.success('Profile updated');
    },
    onError: (err: any) => toast.error(err.message),
  });

  const changePwd = useMutation({
    mutationFn: () => api.post('/api/auth/change-password', pwd),
    onSuccess: () => {
      setPwd({ currentPassword: '', newPassword: '', confirmPassword: '' });
      qc.invalidateQueries({ queryKey: ['my-sessions'] });
      toast.success('Password changed. Other sessions have been revoked.');
    },
    onError: (err: any) => toast.error(err.message),
  });

  const revokeSession = useMutation({
    mutationFn: (id: string) => api.delete(`/api/auth/sessions/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['my-sessions'] });
      toast.success('Session revoked');
    },
  });

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('avatar', file);
    try {
      await api.post('/api/auth/avatar', fd);
      await refreshUser();
      toast.success('Avatar updated');
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">My Profile</h1>
        <p className="text-sm text-muted-foreground">Manage your account information, password, and active sessions.</p>
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center gap-4">
            <UserAvatar name={user?.fullName} src={user?.avatarPath} size="xl" />
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg font-semibold">{user?.fullName}</h2>
                {user?.roleName && <RoleBadge role={user.roleName} />}
              </div>
              <p className="text-sm text-muted-foreground">{user?.email} · @{user?.username}</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {user?.department?.name || 'No department'} · {user?.team?.name || 'No team'}
                {user?.supervisor && ` · Reports to ${user.supervisor.fullName}`}
              </p>
            </div>
            <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border bg-background px-3 text-xs font-medium hover:bg-accent">
              <Upload className="h-3.5 w-3.5" /> Change Photo
              <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={handleAvatarUpload} />
            </label>
          </div>
        </CardHeader>
        <CardContent className="space-y-4 pt-2 border-t">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3">
            <div className="space-y-1.5">
              <Label>Full Name</Label>
              <Input value={fullName} onChange={(e) => setFullName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Job Title</Label>
              <Input value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} placeholder="e.g. Senior Engineer" />
            </div>
            <div className="space-y-1.5">
              <Label>Phone</Label>
              <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+1 555 0100" />
            </div>
            <div className="space-y-1.5">
              <Label>Theme Preference</Label>
              <Select value={theme} onValueChange={(v) => setTheme(v as Theme)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="light">Light</SelectItem>
                  <SelectItem value="dark">Dark</SelectItem>
                  <SelectItem value="system">System Default</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <Button onClick={() => updateProfile.mutate()} disabled={updateProfile.isPending}>
            Save Profile
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <KeyRound className="h-4 w-4" /> Change Password
          </CardTitle>
          <CardDescription>Updating your password automatically signs out all other devices.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <Label>Current Password</Label>
              <Input
                type="password"
                value={pwd.currentPassword}
                onChange={(e) => setPwd((p) => ({ ...p, currentPassword: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label>New Password</Label>
              <Input
                type="password"
                value={pwd.newPassword}
                onChange={(e) => setPwd((p) => ({ ...p, newPassword: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Confirm New Password</Label>
              <Input
                type="password"
                value={pwd.confirmPassword}
                onChange={(e) => setPwd((p) => ({ ...p, confirmPassword: e.target.value }))}
              />
            </div>
          </div>
          <Button variant="outline" onClick={() => changePwd.mutate()} disabled={changePwd.isPending}>
            Update Password
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Monitor className="h-4 w-4" /> Active Sessions
          </CardTitle>
          <CardDescription>Devices currently signed in to your account.</CardDescription>
        </CardHeader>
        <CardContent className="divide-y">
          {(sessionsData?.sessions || []).map((s: any) => (
            <div key={s.id} className="flex items-center justify-between gap-4 py-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium truncate">{s.ipAddress || 'Unknown IP'}</span>
                  {s.isCurrent && <Badge variant="success">Current</Badge>}
                </div>
                <p className="text-xs text-muted-foreground truncate max-w-md">{s.userAgent || 'Browser session'}</p>
                <p className="text-[11px] text-muted-foreground/80">Last active {formatDateTime(s.lastActiveAt)}</p>
              </div>
              {!s.isCurrent && (
                <Button variant="ghost" size="sm" onClick={() => revokeSession.mutate(s.id)}>
                  <LogOut className="h-3.5 w-3.5" /> Revoke
                </Button>
              )}
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
