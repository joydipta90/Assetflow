import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Plus, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';

export default function Organization() {
  const qc = useQueryClient();
  const [deptName, setDeptName] = useState('');
  const [deptCode, setDeptCode] = useState('');
  const [teamName, setTeamName] = useState('');
  const [teamDept, setTeamDept] = useState('');
  const [locName, setLocName] = useState('');
  const [locBuilding, setLocBuilding] = useState('');
  const [catName, setCatName] = useState('');
  const [catPrefix, setCatPrefix] = useState('');

  const { data: depts } = useQuery({ queryKey: ['departments'], queryFn: () => api.get('/api/org/departments') });
  const { data: teams } = useQuery({ queryKey: ['teams'], queryFn: () => api.get('/api/org/teams') });
  const { data: locs } = useQuery({ queryKey: ['locations'], queryFn: () => api.get('/api/org/locations') });
  const { data: cats } = useQuery({ queryKey: ['categories'], queryFn: () => api.get('/api/assets/categories') });

  const addDept = useMutation({
    mutationFn: () => api.post('/api/org/departments', { name: deptName, code: deptCode || null }),
    onSuccess: () => { setDeptName(''); setDeptCode(''); qc.invalidateQueries({ queryKey: ['departments'] }); toast.success('Department added'); },
    onError: (e: any) => toast.error(e.message),
  });
  const delDept = useMutation({
    mutationFn: (id: string) => api.delete(`/api/org/departments/${id}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['departments'] }); toast.success('Department deleted'); },
    onError: (e: any) => toast.error(e.message),
  });

  const addTeam = useMutation({
    mutationFn: () => api.post('/api/org/teams', { name: teamName, departmentId: teamDept || null }),
    onSuccess: () => { setTeamName(''); setTeamDept(''); qc.invalidateQueries({ queryKey: ['teams'] }); toast.success('Team added'); },
    onError: (e: any) => toast.error(e.message),
  });
  const delTeam = useMutation({
    mutationFn: (id: string) => api.delete(`/api/org/teams/${id}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['teams'] }); toast.success('Team deleted'); },
    onError: (e: any) => toast.error(e.message),
  });

  const addLoc = useMutation({
    mutationFn: () => api.post('/api/org/locations', { name: locName, building: locBuilding || null }),
    onSuccess: () => { setLocName(''); setLocBuilding(''); qc.invalidateQueries({ queryKey: ['locations'] }); toast.success('Location added'); },
    onError: (e: any) => toast.error(e.message),
  });
  const delLoc = useMutation({
    mutationFn: (id: string) => api.delete(`/api/org/locations/${id}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['locations'] }); toast.success('Location deleted'); },
    onError: (e: any) => toast.error(e.message),
  });

  const addCat = useMutation({
    mutationFn: () => api.post('/api/assets/categories', { name: catName, prefix: catPrefix }),
    onSuccess: () => { setCatName(''); setCatPrefix(''); qc.invalidateQueries({ queryKey: ['categories'] }); toast.success('Category added'); },
    onError: (e: any) => toast.error(e.message),
  });
  const delCat = useMutation({
    mutationFn: (id: string) => api.delete(`/api/assets/categories/${id}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['categories'] }); toast.success('Category deleted'); },
    onError: (e: any) => toast.error(e.message),
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Organization Structure</h1>
        <p className="text-sm text-muted-foreground">Manage departments, teams/groups, office locations, and asset categories.</p>
      </div>

      <Tabs defaultValue="departments">
        <TabsList>
          <TabsTrigger value="departments">Departments</TabsTrigger>
          <TabsTrigger value="teams">Teams & Groups</TabsTrigger>
          <TabsTrigger value="locations">Locations</TabsTrigger>
          <TabsTrigger value="categories">Asset Categories</TabsTrigger>
        </TabsList>

        <TabsContent value="departments" className="space-y-4">
          <Card className="p-4 flex flex-col sm:flex-row gap-3 items-end">
            <div className="flex-1 w-full space-y-1"><Label>Department Name</Label><Input value={deptName} onChange={(e) => setDeptName(e.target.value)} placeholder="Engineering" /></div>
            <div className="w-full sm:w-36 space-y-1"><Label>Code</Label><Input value={deptCode} onChange={(e) => setDeptCode(e.target.value)} placeholder="ENG" /></div>
            <Button disabled={!deptName.trim() || addDept.isPending} onClick={() => addDept.mutate()}><Plus className="h-4 w-4" /> Add</Button>
          </Card>
          <Card className="divide-y">
            {(depts?.departments || []).map((d: any) => (
              <div key={d.id} className="flex items-center justify-between px-5 py-3.5">
                <div>
                  <p className="font-medium text-sm">{d.name} {d.code && <Badge variant="outline" className="ml-1.5 font-mono">{d.code}</Badge>}</p>
                  <p className="text-xs text-muted-foreground">{d._count?.users ?? 0} users · {d._count?.teams ?? 0} teams · {d._count?.assets ?? 0} assets</p>
                </div>
                <Button variant="ghost" size="icon-sm" onClick={() => delDept.mutate(d.id)}><Trash2 className="h-4 w-4 text-muted-foreground" /></Button>
              </div>
            ))}
          </Card>
        </TabsContent>

        <TabsContent value="teams" className="space-y-4">
          <Card className="p-4 flex flex-col sm:flex-row gap-3 items-end">
            <div className="flex-1 w-full space-y-1"><Label>Team / Group Name</Label><Input value={teamName} onChange={(e) => setTeamName(e.target.value)} placeholder="IT Support Team A" /></div>
            <div className="w-full sm:w-52 space-y-1">
              <Label>Department</Label>
              <Select value={teamDept || 'NONE'} onValueChange={(v) => setTeamDept(v === 'NONE' ? '' : v)}>
                <SelectTrigger><SelectValue placeholder="Optional" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="NONE">None</SelectItem>
                  {(depts?.departments || []).map((d: any) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <Button disabled={!teamName.trim() || addTeam.isPending} onClick={() => addTeam.mutate()}><Plus className="h-4 w-4" /> Add</Button>
          </Card>
          <Card className="divide-y">
            {(teams?.teams || []).map((t: any) => (
              <div key={t.id} className="flex items-center justify-between px-5 py-3.5">
                <div>
                  <p className="font-medium text-sm">{t.name}</p>
                  <p className="text-xs text-muted-foreground">{t.department?.name || 'Cross-department'} · {t._count?.users ?? 0} members</p>
                </div>
                <Button variant="ghost" size="icon-sm" onClick={() => delTeam.mutate(t.id)}><Trash2 className="h-4 w-4 text-muted-foreground" /></Button>
              </div>
            ))}
          </Card>
        </TabsContent>

        <TabsContent value="locations" className="space-y-4">
          <Card className="p-4 flex flex-col sm:flex-row gap-3 items-end">
            <div className="flex-1 w-full space-y-1"><Label>Location Name</Label><Input value={locName} onChange={(e) => setLocName(e.target.value)} placeholder="HQ — 3rd Floor" /></div>
            <div className="w-full sm:w-52 space-y-1"><Label>Building / Address</Label><Input value={locBuilding} onChange={(e) => setLocBuilding(e.target.value)} placeholder="Building A" /></div>
            <Button disabled={!locName.trim() || addLoc.isPending} onClick={() => addLoc.mutate()}><Plus className="h-4 w-4" /> Add</Button>
          </Card>
          <Card className="divide-y">
            {(locs?.locations || []).map((l: any) => (
              <div key={l.id} className="flex items-center justify-between px-5 py-3.5">
                <div>
                  <p className="font-medium text-sm">{l.name}</p>
                  <p className="text-xs text-muted-foreground">{l.building || 'No building specified'} · {l._count?.assets ?? 0} assets</p>
                </div>
                <Button variant="ghost" size="icon-sm" onClick={() => delLoc.mutate(l.id)}><Trash2 className="h-4 w-4 text-muted-foreground" /></Button>
              </div>
            ))}
          </Card>
        </TabsContent>

        <TabsContent value="categories" className="space-y-4">
          <Card className="p-4 flex flex-col sm:flex-row gap-3 items-end">
            <div className="flex-1 w-full space-y-1"><Label>Category Name</Label><Input value={catName} onChange={(e) => setCatName(e.target.value)} placeholder="Docking Stations" /></div>
            <div className="w-full sm:w-40 space-y-1"><Label>ID Prefix (2-6 chars)</Label><Input value={catPrefix} onChange={(e) => setCatPrefix(e.target.value.toUpperCase())} placeholder="DK" maxLength={6} /></div>
            <Button disabled={!catName.trim() || catPrefix.length < 2 || addCat.isPending} onClick={() => addCat.mutate()}><Plus className="h-4 w-4" /> Add</Button>
          </Card>
          <Card>
            <CardHeader><CardTitle className="text-sm font-medium text-muted-foreground">Configured Categories (prefix generates Asset IDs automatically)</CardTitle></CardHeader>
            <CardContent className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {(cats?.categories || []).map((c: any) => (
                <div key={c.id} className="flex items-center justify-between rounded-lg border p-3">
                  <div>
                    <p className="font-medium text-sm">{c.name}</p>
                    <p className="text-xs text-muted-foreground font-mono">Prefix: {c.prefix} · {c._count?.assets ?? 0} assets</p>
                  </div>
                  <Button variant="ghost" size="icon-sm" onClick={() => delCat.mutate(c.id)} disabled={c._count?.assets > 0}>
                    <Trash2 className="h-4 w-4 text-muted-foreground" />
                  </Button>
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
