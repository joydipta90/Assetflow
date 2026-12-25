import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Edit, Eye, KeyRound, Lock, Plus, Search, Shield, UserX } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { humanize } from '@/lib/format';
import { RoleBadge } from '@/components/common/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

const emptyUser = {
  fullName: '',
  username: '',
  email: '',
  employeeId: '',
  password: '',
  roleName: 'EMPLOYEE',
  departmentId: '',
  teamId: '',
  supervisorId: '',
  jobTitle: '',
  phone: '',
  monitoringMode: 'RESTRICTED',
};

export default function Users() {
  const { isSuperAdmin, hasPermission } = useAuth();
  const qc = useQueryClient();

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [createOpen, setCreateOpen] = useState(false);
  const [editUser, setEditUser] = useState<any>(null);
  const [form, setForm] = useState({ ...emptyUser });

  const [scopeUser, setScopeUser] = useState<any>(null);
  const [scopeMode, setScopeMode] = useState<'GLOBAL' | 'RESTRICTED' | 'DISABLED'>('RESTRICTED');
  const [scopeTeamIds, setScopeTeamIds] = useState<string[]>([]);
  const [scopeDeptIds, setScopeDeptIds] = useState<string[]>([]);

  const [pwdUser, setPwdUser] = useState<any>(null);
  const [newPassword, setNewPassword] = useState('');

  const [permUser, setPermUser] = useState<any>(null);
  const [permMap, setPermMap] = useState<Record<string, boolean>>({});

  const query = new URLSearchParams({
    limit: '50',
    ...(search ? { search } : {}),
    ...(roleFilter !== 'ALL' ? { role: roleFilter } : {}),
  }).toString();

  const { data, isLoading } = useQuery({ queryKey: ['users', query], queryFn: () => api.get(`/api/users?${query}`) });
  const { data: deptsData } = useQuery({ queryKey: ['departments'], queryFn: () => api.get('/api/org/departments') });
  const { data: teamsData } = useQuery({ queryKey: ['teams'], queryFn: () => api.get('/api/org/teams') });
  const { data: supsData } = useQuery({ queryKey: ['supervisors-list'], queryFn: () => api.get('/api/users/supervisors-list') });
  const { data: rolesData } = useQuery({ queryKey: ['roles-catalog'], queryFn: () => api.get('/api/users/roles'), enabled: isSuperAdmin });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['users'] });
    qc.invalidateQueries({ queryKey: ['supervisors-list'] });
  };

  const saveUser = useMutation({
    mutationFn: () => {
      const payload = {
        ...form,
        employeeId: form.employeeId || null,
        departmentId: form.departmentId || null,
        teamId: form.teamId || null,
        supervisorId: form.supervisorId || null,
        jobTitle: form.jobTitle || null,
        phone: form.phone || null,
      };
      if (editUser) {
        const { password, ...rest } = payload;
        return api.patch(`/api/users/${editUser.id}`, rest);
      }
      return api.post('/api/users', payload);
    },
    onSuccess: () => {
      toast.success(editUser ? 'User updated' : 'User created');
      setCreateOpen(false);
      setEditUser(null);
      setForm({ ...emptyUser });
      refresh();
    },
    onError: (err: any) => toast.error(err.message),
  });

  const saveScope = useMutation({
    mutationFn: () =>
      api.put(`/api/users/${scopeUser.id}/monitoring-scope`, {
        monitoringMode: scopeMode,
        teamIds: scopeTeamIds,
        departmentIds: scopeDeptIds,
      }),
    onSuccess: () => {
      toast.success('Monitoring scope saved');
      setScopeUser(null);
      refresh();
    },
    onError: (err: any) => toast.error(err.message),
  });

  const resetPwd = useMutation({
    mutationFn: () => api.post(`/api/users/${pwdUser.id}/reset-password`, { newPassword }),
    onSuccess: () => {
      toast.success('Password reset and user sessions revoked');
      setPwdUser(null);
      setNewPassword('');
    },
    onError: (err: any) => toast.error(err.message),
  });

  const toggleActive = useMutation({
    mutationFn: (u: any) => api.patch(`/api/users/${u.id}`, { isActive: !u.isActive }),
    onSuccess: () => {
      toast.success('Account status updated');
      refresh();
    },
    onError: (err: any) => toast.error(err.message),
  });

  const savePerms = useMutation({
    mutationFn: () => {
      const roleObj = (rolesData?.roles || []).find((r: any) => r.name === permUser?.role?.name);
      const baseKeys = new Set<string>((roleObj?.rolePermissions || []).map((rp: any) => rp.permission.key));
      const overrides: Array<{ permissionKey: string; granted: boolean }> = [];
      for (const p of rolesData?.permissions || []) {
        const desired = Boolean(permMap[p.key]);
        if (desired !== baseKeys.has(p.key)) {
          overrides.push({ permissionKey: p.key, granted: desired });
        }
      }
      return api.put(`/api/users/${permUser.id}/permissions`, { overrides });
    },
    onSuccess: () => {
      toast.success('Individual permissions updated');
      setPermUser(null);
      refresh();
    },
    onError: (err: any) => toast.error(err.message),
  });

  const openPermissions = async (u: any) => {
    try {
      const res = await api.get(`/api/users/${u.id}`);
      const roleObj = (rolesData?.roles || []).find((r: any) => r.name === u.role?.name);
      const next: Record<string, boolean> = {};
      for (const p of rolesData?.permissions || []) next[p.key] = false;
      for (const rp of roleObj?.rolePermissions || []) next[rp.permission.key] = true;
      for (const ov of res.user?.permissionOverrides || []) next[ov.permission.key] = ov.granted;
      setPermMap(next);
      setPermUser(u);
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const openEdit = (u: any) => {
    setEditUser(u);
    setForm({
      fullName: u.fullName,
      username: u.username,
      email: u.email,
      employeeId: u.employeeId || '',
      password: '',
      roleName: u.role?.name || 'EMPLOYEE',
      departmentId: u.departmentId || '',
      teamId: u.teamId || '',
      supervisorId: u.supervisorId || '',
      jobTitle: u.jobTitle || '',
      phone: u.phone || '',
      monitoringMode: u.monitoringMode || 'RESTRICTED',
    });
    setCreateOpen(true);
  };

  const openScope = (u: any) => {
    setScopeUser(u);
    setScopeMode(u.monitoringMode || 'RESTRICTED');
    setScopeTeamIds((u.supervisorScopes || []).filter((s: any) => s.teamId).map((s: any) => s.teamId));
    setScopeDeptIds((u.supervisorScopes || []).filter((s: any) => s.departmentId).map((s: any) => s.departmentId));
  };

  const items = data?.items || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Users & Monitoring Scopes</h1>
          <p className="text-sm text-muted-foreground">Manage accounts, roles, reporting lines, and supervisor visibility scopes.</p>
        </div>
        {hasPermission('users.create') && (
          <Button onClick={() => { setEditUser(null); setForm({ ...emptyUser }); setCreateOpen(true); }}>
            <Plus className="h-4 w-4" /> Add User
          </Button>
        )}
      </div>

      <Card className="p-3.5 flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input className="pl-9" placeholder="Search by name, username, email, or employee ID..." value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <Select value={roleFilter} onValueChange={setRoleFilter}>
          <SelectTrigger className="w-full sm:w-[170px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All Roles</SelectItem>
            <SelectItem value="SUPER_ADMIN">Super Admin</SelectItem>
            <SelectItem value="ADMIN">Admin</SelectItem>
            <SelectItem value="SUPERVISOR">Supervisor</SelectItem>
            <SelectItem value="EMPLOYEE">Employee</SelectItem>
          </SelectContent>
        </Select>
      </Card>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-4 py-3">User</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3 hidden md:table-cell">Department / Team</th>
                <th className="px-4 py-3 hidden lg:table-cell">Supervisor / Scope</th>
                <th className="px-4 py-3">Assets</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {isLoading ? (
                <tr><td colSpan={7} className="p-8 text-center text-muted-foreground">Loading users...</td></tr>
              ) : items.length === 0 ? (
                <tr><td colSpan={7} className="p-8 text-center text-muted-foreground">No users found.</td></tr>
              ) : (
                items.map((u: any) => (
                  <tr key={u.id} className="hover:bg-muted/30">
                    <td className="px-4 py-3">
                      <p className="font-semibold">{u.fullName}</p>
                      <p className="text-xs text-muted-foreground">{u.email} · @{u.username}</p>
                    </td>
                    <td className="px-4 py-3"><RoleBadge role={u.role?.name} /></td>
                    <td className="px-4 py-3 hidden md:table-cell text-xs">
                      <p>{u.department?.name || '—'}</p>
                      <p className="text-muted-foreground">{u.team?.name || ''}</p>
                    </td>
                    <td className="px-4 py-3 hidden lg:table-cell text-xs">
                      {u.role?.name === 'SUPERVISOR' ? (
                        <Badge variant={u.monitoringMode === 'GLOBAL' ? 'success' : u.monitoringMode === 'DISABLED' ? 'danger' : 'warning'}>
                          <Eye className="h-3 w-3" /> {humanize(u.monitoringMode)}
                        </Badge>
                      ) : (
                        <span className="text-muted-foreground">{u.supervisor?.fullName || '—'}</span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-medium tabular-nums">{u._count?.assignedAssets ?? 0}</td>
                    <td className="px-4 py-3">
                      <Badge variant={u.isActive ? 'success' : 'muted'}>{u.isActive ? 'Active' : 'Inactive'}</Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex gap-1">
                        {hasPermission('supervisors.manage_scopes') && u.role?.name === 'SUPERVISOR' && (
                          <Button variant="ghost" size="icon-sm" title="Configure monitoring scope" onClick={() => openScope(u)}>
                            <Shield className="h-4 w-4 text-primary" />
                          </Button>
                        )}
                        {isSuperAdmin && u.role?.name === 'ADMIN' && (
                          <Button variant="ghost" size="icon-sm" title="Customize Admin permissions" onClick={() => openPermissions(u)}>
                            <Lock className="h-4 w-4 text-violet-500" />
                          </Button>
                        )}
                        {hasPermission('users.edit') && (
                          <Button variant="ghost" size="icon-sm" title="Edit user" onClick={() => openEdit(u)}>
                            <Edit className="h-4 w-4" />
                          </Button>
                        )}
                        {hasPermission('users.reset_password') && (
                          <Button variant="ghost" size="icon-sm" title="Reset password" onClick={() => setPwdUser(u)}>
                            <KeyRound className="h-4 w-4" />
                          </Button>
                        )}
                        {hasPermission('users.delete') && u.role?.name !== 'SUPER_ADMIN' && (
                          <Button variant="ghost" size="icon-sm" title={u.isActive ? 'Deactivate' : 'Activate'} onClick={() => toggleActive.mutate(u)}>
                            <UserX className="h-4 w-4 text-muted-foreground" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Add/Edit User Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>{editUser ? 'Edit User' : 'Add New User'}</DialogTitle>
            <DialogDescription>Configure account details, role, and reporting supervisor.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 py-1">
            <div className="space-y-1.5"><Label>Full Name *</Label><Input value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} /></div>
            <div className="space-y-1.5"><Label>Username *</Label><Input value={form.username} disabled={Boolean(editUser)} onChange={(e) => setForm({ ...form, username: e.target.value })} /></div>
            <div className="space-y-1.5"><Label>Email *</Label><Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
            <div className="space-y-1.5"><Label>Employee ID</Label><Input value={form.employeeId} onChange={(e) => setForm({ ...form, employeeId: e.target.value })} placeholder="EMP-001" /></div>
            {!editUser && (
              <div className="sm:col-span-2 space-y-1.5">
                <Label>Initial Password * (min 8 chars)</Label>
                <Input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
              </div>
            )}
            <div className="space-y-1.5">
              <Label>Role *</Label>
              <Select value={form.roleName} onValueChange={(v) => setForm({ ...form, roleName: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="EMPLOYEE">Employee</SelectItem>
                  <SelectItem value="SUPERVISOR">Supervisor / TL</SelectItem>
                  {isSuperAdmin && <SelectItem value="ADMIN">Admin</SelectItem>}
                  {isSuperAdmin && <SelectItem value="SUPER_ADMIN">Super Admin</SelectItem>}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Assigned Supervisor</Label>
              <Select value={form.supervisorId || 'NONE'} onValueChange={(v) => setForm({ ...form, supervisorId: v === 'NONE' ? '' : v })}>
                <SelectTrigger><SelectValue placeholder="None" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="NONE">No Supervisor</SelectItem>
                  {(supsData?.supervisors || []).map((s: any) => (
                    <SelectItem key={s.id} value={s.id}>{s.fullName} ({s.role?.displayName})</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Department</Label>
              <Select value={form.departmentId || 'NONE'} onValueChange={(v) => setForm({ ...form, departmentId: v === 'NONE' ? '' : v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="NONE">None</SelectItem>
                  {(deptsData?.departments || []).map((d: any) => (
                    <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Team / Group</Label>
              <Select value={form.teamId || 'NONE'} onValueChange={(v) => setForm({ ...form, teamId: v === 'NONE' ? '' : v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="NONE">None</SelectItem>
                  {(teamsData?.teams || []).map((t: any) => (
                    <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5"><Label>Job Title</Label><Input value={form.jobTitle} onChange={(e) => setForm({ ...form, jobTitle: e.target.value })} /></div>
            <div className="space-y-1.5"><Label>Phone</Label><Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button onClick={() => saveUser.mutate()} disabled={saveUser.isPending}>
              {saveUser.isPending ? 'Saving...' : editUser ? 'Save Changes' : 'Create User'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Supervisor Monitoring Scope Dialog */}
      <Dialog open={Boolean(scopeUser)} onOpenChange={(o) => !o && setScopeUser(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Supervisor Monitoring Scope</DialogTitle>
            <DialogDescription>Configure which employees and deployments {scopeUser?.fullName} can monitor.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Visibility Mode</Label>
              <Select value={scopeMode} onValueChange={(v: any) => setScopeMode(v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="GLOBAL">Global Monitoring — All employees & assets</SelectItem>
                  <SelectItem value="RESTRICTED">Restricted Group — Assigned teams & departments only</SelectItem>
                  <SelectItem value="DISABLED">Temporarily Disabled — Own records only</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {scopeMode === 'RESTRICTED' && (
              <>
                <div className="space-y-2">
                  <Label>Authorized Teams / Groups</Label>
                  <div className="max-h-36 overflow-y-auto rounded-lg border divide-y">
                    {(teamsData?.teams || []).map((t: any) => (
                      <label key={t.id} className="flex items-center gap-2.5 px-3 py-2 text-sm cursor-pointer hover:bg-muted/40">
                        <Checkbox
                          checked={scopeTeamIds.includes(t.id)}
                          onCheckedChange={(v) => setScopeTeamIds((p) => (v ? [...p, t.id] : p.filter((x) => x !== t.id)))}
                        />
                        <span>{t.name}</span>
                      </label>
                    ))}
                  </div>
                </div>
                <div className="space-y-2">
                  <Label>Authorized Departments</Label>
                  <div className="max-h-36 overflow-y-auto rounded-lg border divide-y">
                    {(deptsData?.departments || []).map((d: any) => (
                      <label key={d.id} className="flex items-center gap-2.5 px-3 py-2 text-sm cursor-pointer hover:bg-muted/40">
                        <Checkbox
                          checked={scopeDeptIds.includes(d.id)}
                          onCheckedChange={(v) => setScopeDeptIds((p) => (v ? [...p, d.id] : p.filter((x) => x !== d.id)))}
                        />
                        <span>{d.name}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setScopeUser(null)}>Cancel</Button>
            <Button onClick={() => saveScope.mutate()} disabled={saveScope.isPending}>Save Scope</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reset Password Dialog */}
      <Dialog open={Boolean(pwdUser)} onOpenChange={(o) => !o && setPwdUser(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Reset Password</DialogTitle>
            <DialogDescription>Set a new password for {pwdUser?.fullName}. All existing sessions will be revoked.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label>New Password (min 8 characters)</Label>
            <Input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPwdUser(null)}>Cancel</Button>
            <Button disabled={newPassword.length < 8 || resetPwd.isPending} onClick={() => resetPwd.mutate()}>Reset Password</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Super Admin: Individual Admin Permission Overrides */}
      <Dialog open={Boolean(permUser)} onOpenChange={(o) => !o && setPermUser(null)}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Customize Admin Permissions</DialogTitle>
            <DialogDescription>Restrict or grant individual capabilities for {permUser?.fullName}.</DialogDescription>
          </DialogHeader>
          <div className="max-h-80 overflow-y-auto rounded-lg border divide-y">
            {(rolesData?.permissions || []).map((p: any) => (
              <label key={p.key} className="flex items-start gap-3 px-3.5 py-2.5 cursor-pointer hover:bg-muted/40">
                <Checkbox
                  checked={Boolean(permMap[p.key])}
                  onCheckedChange={(v) => setPermMap((m) => ({ ...m, [p.key]: Boolean(v) }))}
                  className="mt-0.5"
                />
                <div className="min-w-0">
                  <p className="text-xs font-mono font-semibold">{p.key}</p>
                  <p className="text-xs text-muted-foreground">{p.description}</p>
                </div>
              </label>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPermUser(null)}>Cancel</Button>
            <Button onClick={() => savePerms.mutate()} disabled={savePerms.isPending}>
              {savePerms.isPending ? 'Saving...' : 'Save Permissions'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
