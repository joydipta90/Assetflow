import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Database, Download, Save, Trash2, Upload } from 'lucide-react';
import { api } from '@/lib/api';
import { useOrg } from '@/context/OrgContext';
import { useAuth } from '@/context/AuthContext';
import { formatBytes } from '@/lib/utils';
import { formatDateTime } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

export default function Settings() {
  const qc = useQueryClient();
  const { refreshSetupStatus } = useOrg();
  const { isSuperAdmin, hasPermission } = useAuth();

  const { data: orgData } = useQuery({ queryKey: ['org-settings'], queryFn: () => api.get('/api/org') });
  const { data: sysData } = useQuery({ queryKey: ['system-settings'], queryFn: () => api.get('/api/system/settings') });
  const { data: backupsData } = useQuery({
    queryKey: ['backups'],
    queryFn: () => api.get('/api/system/backups'),
    enabled: hasPermission('system.backup'),
  });

  const [orgForm, setOrgForm] = useState<any>({});
  const [settings, setSettings] = useState<any>({});

  useEffect(() => {
    if (orgData?.organization) setOrgForm(orgData.organization);
  }, [orgData]);

  useEffect(() => {
    if (sysData?.settings) setSettings(sysData.settings);
  }, [sysData]);

  const saveOrg = useMutation({
    mutationFn: () =>
      api.patch('/api/org', {
        name: orgForm.name,
        shortName: orgForm.shortName,
        contactEmail: orgForm.contactEmail || '',
        timezone: orgForm.timezone,
        dateFormat: orgForm.dateFormat,
        timeFormat: orgForm.timeFormat,
        description: orgForm.description || '',
      }),
    onSuccess: async () => {
      await refreshSetupStatus();
      toast.success('Organization branding saved');
    },
    onError: (e: any) => toast.error(e.message),
  });

  const saveSettings = useMutation({
    mutationFn: (subset: Record<string, unknown>) => api.put('/api/system/settings', subset),
    onSuccess: async () => {
      await refreshSetupStatus();
      qc.invalidateQueries({ queryKey: ['system-settings'] });
      qc.invalidateQueries({ queryKey: ['messaging-policy'] });
      toast.success('Settings saved');
    },
    onError: (e: any) => toast.error(e.message),
  });

  const createBackup = useMutation({
    mutationFn: () => api.post('/api/system/backups'),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['backups'] });
      toast.success('Database backup created safely (SQLite VACUUM INTO)');
    },
    onError: (e: any) => toast.error(e.message),
  });

  const deleteBackup = useMutation({
    mutationFn: (name: string) => api.delete(`/api/system/backups/${encodeURIComponent(name)}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['backups'] });
      toast.success('Backup removed');
    },
    onError: (e: any) => toast.error(e.message),
  });

  const runRetention = useMutation({
    mutationFn: () => api.post('/api/system/retention/cleanup'),
    onSuccess: (res) => {
      toast.success(`Cleanup done: ${res.removed.auditLogs} logs, ${res.removed.notifications} notifications, ${res.removed.expiredSessions} sessions removed.`);
    },
    onError: (e: any) => toast.error(e.message),
  });

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('logo', file);
    try {
      const res = await api.post('/api/org/logo', fd);
      setOrgForm(res.organization);
      await refreshSetupStatus();
      toast.success('Logo updated');
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const ToggleRow = ({ k, title, desc }: { k: string; title: string; desc: string }) => (
    <div className="flex items-center justify-between gap-4 py-3.5">
      <div>
        <p className="text-sm font-medium">{title}</p>
        <p className="text-xs text-muted-foreground">{desc}</p>
      </div>
      <Switch
        checked={Boolean(settings[k])}
        onCheckedChange={(v) => setSettings((s: any) => ({ ...s, [k]: v }))}
      />
    </div>
  );

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">System Settings</h1>
        <p className="text-sm text-muted-foreground">Configure organization branding, workflows, messaging policy, security, and SQLite backups.</p>
      </div>

      <Tabs defaultValue="branding">
        <TabsList>
          <TabsTrigger value="branding">Branding</TabsTrigger>
          <TabsTrigger value="messaging">Messaging Policy</TabsTrigger>
          <TabsTrigger value="workflow">Workflow & Security</TabsTrigger>
          <TabsTrigger value="notifications">Notifications</TabsTrigger>
          {hasPermission('system.backup') && <TabsTrigger value="backups">Backups & Retention</TabsTrigger>}
        </TabsList>

        <TabsContent value="branding">
          <Card>
            <CardHeader>
              <CardTitle>Organization Branding</CardTitle>
              <CardDescription>Displayed across the sidebar, login page, and exports.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center gap-4">
                {orgForm.logoPath ? (
                  <img src={orgForm.logoPath} alt="logo" className="h-14 w-14 rounded-xl border object-contain p-1" />
                ) : (
                  <div className="flex h-14 w-14 items-center justify-center rounded-xl border bg-muted text-xs text-muted-foreground">No Logo</div>
                )}
                <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border bg-background px-3 text-xs font-medium hover:bg-accent">
                  <Upload className="h-3.5 w-3.5" /> Update Logo
                  <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={handleLogoUpload} />
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5"><Label>Organization Name</Label><Input value={orgForm.name || ''} onChange={(e) => setOrgForm({ ...orgForm, name: e.target.value })} /></div>
                <div className="space-y-1.5"><Label>Short Name</Label><Input value={orgForm.shortName || ''} onChange={(e) => setOrgForm({ ...orgForm, shortName: e.target.value })} /></div>
                <div className="space-y-1.5"><Label>Contact Email</Label><Input value={orgForm.contactEmail || ''} onChange={(e) => setOrgForm({ ...orgForm, contactEmail: e.target.value })} /></div>
                <div className="space-y-1.5"><Label>Timezone</Label><Input value={orgForm.timezone || 'UTC'} onChange={(e) => setOrgForm({ ...orgForm, timezone: e.target.value })} /></div>
                <div className="space-y-1.5"><Label>Application Name</Label><Input value={settings.app_name || 'AssetFlow'} onChange={(e) => setSettings({ ...settings, app_name: e.target.value })} /></div>
              </div>
              <div className="space-y-1.5"><Label>Description</Label><Textarea value={orgForm.description || ''} onChange={(e) => setOrgForm({ ...orgForm, description: e.target.value })} /></div>
              <Button onClick={() => { saveOrg.mutate(); saveSettings.mutate({ app_name: settings.app_name }); }}>
                <Save className="h-4 w-4" /> Save Branding
              </Button>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="messaging">
          <Card>
            <CardHeader>
              <CardTitle>Messaging Permissions Policy</CardTitle>
              <CardDescription>Enforced live on both REST APIs and Socket.IO connections without restarting.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="divide-y">
                <ToggleRow k="msg_employee_to_employee" title="Employee-to-Employee Messaging" desc="Disabled by default for focused communication." />
                <ToggleRow k="msg_tl_to_tl" title="Supervisor-to-Supervisor (TL-to-TL)" desc="Allow team leaders to message each other." />
                <ToggleRow k="msg_tl_to_admin" title="Supervisor-to-Admin" desc="Allow supervisors to contact administrators." />
                <ToggleRow k="msg_user_to_admin" title="Employee-to-Admin" desc="Allow employees to message IT admins." />
                <ToggleRow k="msg_user_to_tl" title="Employee-to-Supervisor" desc="Allow employees to message their assigned supervisor." />
                <ToggleRow k="msg_group_conversations" title="Group Conversations" desc="Allow users to create multi-member chat groups." />
                <ToggleRow k="msg_attachments_enabled" title="File Attachments" desc="Allow file sharing inside chat conversations." />
              </div>
              <div className="max-w-xs space-y-1.5">
                <Label>Max Attachment Size (MB)</Label>
                <Input
                  type="number"
                  min={1}
                  max={25}
                  value={settings.msg_max_attachment_mb ?? 10}
                  onChange={(e) => setSettings({ ...settings, msg_max_attachment_mb: Number(e.target.value) })}
                />
              </div>
              <Button
                onClick={() =>
                  saveSettings.mutate({
                    msg_employee_to_employee: settings.msg_employee_to_employee,
                    msg_tl_to_tl: settings.msg_tl_to_tl,
                    msg_tl_to_admin: settings.msg_tl_to_admin,
                    msg_user_to_admin: settings.msg_user_to_admin,
                    msg_user_to_tl: settings.msg_user_to_tl,
                    msg_group_conversations: settings.msg_group_conversations,
                    msg_attachments_enabled: settings.msg_attachments_enabled,
                    msg_max_attachment_mb: settings.msg_max_attachment_mb,
                  })
                }
              >
                <Save className="h-4 w-4" /> Save Messaging Policy
              </Button>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="workflow">
          <Card>
            <CardHeader>
              <CardTitle>Workflow & Session Security</CardTitle>
              <CardDescription>Approval routing rules and login session policies.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="divide-y">
                <ToggleRow k="require_supervisor_approval" title="Require Supervisor Approval" desc="Route employee requests to Supervisor before Admin." />
                <ToggleRow k="allow_direct_admin_when_no_supervisor" title="Direct Admin Routing (No Supervisor)" desc="Send requests straight to Admin when employee has no supervisor." />
                <ToggleRow k="allow_reassignment_requests" title="Allow Reassignment Requests" desc="Permit employees to request reassignment of already-deployed assets." />
                <ToggleRow k="show_holder_department_to_employees" title="Show Holder Department" desc="Display current holder's department on deployed asset pages." />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
                <div className="space-y-1.5">
                  <Label>Session Timeout (min)</Label>
                  <Input
                    type="number"
                    value={settings.session_timeout_minutes ?? 480}
                    onChange={(e) => setSettings({ ...settings, session_timeout_minutes: Number(e.target.value) })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Max Sessions / User</Label>
                  <Input
                    type="number"
                    value={settings.max_sessions_per_user ?? 5}
                    onChange={(e) => setSettings({ ...settings, max_sessions_per_user: Number(e.target.value) })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Default Supervisor Mode</Label>
                  <Select
                    value={settings.default_supervisor_monitoring_mode || 'RESTRICTED'}
                    onValueChange={(v) => setSettings({ ...settings, default_supervisor_monitoring_mode: v })}
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="RESTRICTED">Restricted</SelectItem>
                      <SelectItem value="GLOBAL">Global</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <Button
                onClick={() =>
                  saveSettings.mutate({
                    require_supervisor_approval: settings.require_supervisor_approval,
                    allow_direct_admin_when_no_supervisor: settings.allow_direct_admin_when_no_supervisor,
                    allow_reassignment_requests: settings.allow_reassignment_requests,
                    show_holder_department_to_employees: settings.show_holder_department_to_employees,
                    session_timeout_minutes: settings.session_timeout_minutes,
                    max_sessions_per_user: settings.max_sessions_per_user,
                    default_supervisor_monitoring_mode: settings.default_supervisor_monitoring_mode,
                  })
                }
              >
                <Save className="h-4 w-4" /> Save Workflow & Security
              </Button>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="notifications">
          <Card>
            <CardHeader><CardTitle>Notification Preferences</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="divide-y">
                <ToggleRow k="notif_on_request_events" title="Request Events" desc="Notify on submissions, approvals, and rejections." />
                <ToggleRow k="notif_on_asset_events" title="Asset Lifecycle Events" desc="Notify on assignment, reassignment, return, and status changes." />
                <ToggleRow k="notif_on_chat_message" title="Chat Messages" desc="Send in-app alerts when new direct or group messages arrive." />
              </div>
              <Button
                onClick={() =>
                  saveSettings.mutate({
                    notif_on_request_events: settings.notif_on_request_events,
                    notif_on_asset_events: settings.notif_on_asset_events,
                    notif_on_chat_message: settings.notif_on_chat_message,
                  })
                }
              >
                <Save className="h-4 w-4" /> Save Notification Settings
              </Button>
            </CardContent>
          </Card>
        </TabsContent>

        {hasPermission('system.backup') && (
          <TabsContent value="backups" className="space-y-4">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <div>
                  <CardTitle className="flex items-center gap-2"><Database className="h-4 w-4" /> SQLite Database Backups</CardTitle>
                  <CardDescription>Atomic hot backups using SQLite VACUUM INTO (safe while users are active).</CardDescription>
                </div>
                <Button size="sm" onClick={() => createBackup.mutate()} disabled={createBackup.isPending}>
                  {createBackup.isPending ? 'Creating...' : 'Create Backup Now'}
                </Button>
              </CardHeader>
              <CardContent className="divide-y">
                {(backupsData?.backups || []).length === 0 ? (
                  <p className="py-6 text-center text-sm text-muted-foreground">No backups created yet.</p>
                ) : (
                  backupsData.backups.map((b: any) => (
                    <div key={b.name} className="flex items-center justify-between py-3 gap-4">
                      <div>
                        <p className="font-mono text-xs font-medium">{b.name}</p>
                        <p className="text-[11px] text-muted-foreground">{formatBytes(b.sizeBytes)} · {formatDateTime(b.createdAt)}</p>
                      </div>
                      <div className="flex gap-1">
                        <a href={`/api/system/backups/${encodeURIComponent(b.name)}/download`}>
                          <Button variant="outline" size="sm"><Download className="h-3.5 w-3.5" /> Download</Button>
                        </a>
                        <Button variant="ghost" size="icon-sm" onClick={() => deleteBackup.mutate(b.name)}>
                          <Trash2 className="h-4 w-4 text-muted-foreground" />
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            {isSuperAdmin && (
              <Card>
                <CardHeader>
                  <CardTitle>Data Retention Policy</CardTitle>
                  <CardDescription>Manage retention limits and execute manual cleanup.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="space-y-1.5">
                      <Label>Audit Log Retention (days)</Label>
                      <Input type="number" value={settings.audit_retention_days ?? 365} onChange={(e) => setSettings({ ...settings, audit_retention_days: Number(e.target.value) })} />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Read Notification Days</Label>
                      <Input type="number" value={settings.notification_retention_days ?? 90} onChange={(e) => setSettings({ ...settings, notification_retention_days: Number(e.target.value) })} />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Max Backup Files Kept</Label>
                      <Input type="number" value={settings.backup_retention_count ?? 10} onChange={(e) => setSettings({ ...settings, backup_retention_count: Number(e.target.value) })} />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      onClick={() =>
                        saveSettings.mutate({
                          audit_retention_days: settings.audit_retention_days,
                          notification_retention_days: settings.notification_retention_days,
                          backup_retention_count: settings.backup_retention_count,
                        })
                      }
                    >
                      Save Retention Policy
                    </Button>
                    <Button variant="outline" onClick={() => runRetention.mutate()} disabled={runRetention.isPending}>
                      Run Retention Cleanup Now
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )}
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}
