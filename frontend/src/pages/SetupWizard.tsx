import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import {
  Building2,
  Check,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Rocket,
  ShieldCheck,
  Sliders,
  Upload,
} from 'lucide-react';
import { api, setCsrfToken } from '@/lib/api';
import { useOrg } from '@/context/OrgContext';
import { useAuth } from '@/context/AuthContext';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';

const TIMEZONES = [
  'UTC',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'Asia/Kolkata',
  'Asia/Dubai',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Australia/Sydney',
];

const STEPS = [
  { id: 1, title: 'Organization', icon: Building2 },
  { id: 2, title: 'Administrator', icon: ShieldCheck },
  { id: 3, title: 'Configuration', icon: Sliders },
  { id: 4, title: 'Complete', icon: Rocket },
];

export default function SetupWizard() {
  const navigate = useNavigate();
  const { refreshSetupStatus } = useOrg();
  const { refreshUser } = useAuth();

  const [step, setStep] = useState(1);
  const [submitting, setSubmitting] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);

  const [form, setForm] = useState({
    organizationName: '',
    organizationShortName: '',
    organizationLogoPath: '' as string,
    contactEmail: '',
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    dateFormat: 'YYYY-MM-DD',
    timeFormat: 'HH:mm',
    description: '',

    adminFullName: '',
    adminUsername: '',
    adminEmail: '',
    adminPassword: '',
    adminConfirmPassword: '',

    appName: 'AssetFlow',
    sessionTimeoutMinutes: 480,
    maxSessionsPerUser: 5,
    defaultMonitoringMode: 'RESTRICTED' as 'GLOBAL' | 'RESTRICTED',
    notifOnRequestEvents: true,
    notifOnAssetEvents: true,
    notifOnChatMessage: true,
    includeDefaultCategories: true,
  });

  const update = (key: string, value: unknown) => setForm((f) => ({ ...f, [key]: value }));

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingLogo(true);
    try {
      const fd = new FormData();
      fd.append('logo', file);
      const res = await api.post('/api/setup/logo', fd);
      update('organizationLogoPath', res.logoPath);
      toast.success('Organization logo uploaded');
    } catch (err: any) {
      toast.error(err.message || 'Logo upload failed');
    } finally {
      setUploadingLogo(false);
    }
  };

  const validateStep = (s: number): boolean => {
    if (s === 1) {
      if (form.organizationName.trim().length < 2) {
        toast.error('Please enter your organization name.');
        return false;
      }
      if (form.organizationShortName.trim().length < 1) {
        toast.error('Please enter a short name or abbreviation.');
        return false;
      }
    }
    if (s === 2) {
      if (form.adminFullName.trim().length < 2) {
        toast.error('Administrator full name is required.');
        return false;
      }
      if (!/^[a-zA-Z0-9._-]{3,}$/.test(form.adminUsername.trim())) {
        toast.error('Username must be at least 3 characters (letters, numbers, ., _, -).');
        return false;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.adminEmail.trim())) {
        toast.error('Please enter a valid administrator email.');
        return false;
      }
      if (form.adminPassword.length < 8) {
        toast.error('Password must be at least 8 characters long.');
        return false;
      }
      if (form.adminPassword !== form.adminConfirmPassword) {
        toast.error('Passwords do not match.');
        return false;
      }
    }
    return true;
  };

  const handleNext = () => {
    if (validateStep(step)) {
      setStep((s) => Math.min(4, s + 1));
    }
  };

  const handleComplete = async () => {
    setSubmitting(true);
    try {
      const res = await api.post('/api/setup/complete', form);
      setCsrfToken(res.csrfToken || null);
      await refreshSetupStatus();
      await refreshUser();
      toast.success('AssetFlow initialized successfully!');
      navigate('/');
    } catch (err: any) {
      toast.error(err.message || 'Failed to complete setup');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-background via-background to-muted/40 flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-2xl">
        {/* Header */}
        <div className="mb-8 text-center">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-md">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">Welcome to {form.appName || 'AssetFlow'}</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            First-time setup wizard — configure your organization and initial Super Administrator.
          </p>
        </div>

        {/* Stepper */}
        <div className="mb-6 flex items-center justify-between px-2">
          {STEPS.map((s, idx) => {
            const active = step === s.id;
            const done = step > s.id;
            return (
              <React.Fragment key={s.id}>
                <div className="flex flex-col items-center gap-1.5">
                  <div
                    className={cn(
                      'flex h-9 w-9 items-center justify-center rounded-full border text-xs font-semibold transition-all',
                      done
                        ? 'border-primary bg-primary text-primary-foreground'
                        : active
                        ? 'border-primary bg-primary/10 text-primary ring-4 ring-primary/10'
                        : 'border-border bg-card text-muted-foreground'
                    )}
                  >
                    {done ? <Check className="h-4 w-4" /> : <s.icon className="h-4 w-4" />}
                  </div>
                  <span className={cn('text-xs font-medium hidden sm:block', active ? 'text-foreground' : 'text-muted-foreground')}>
                    {s.title}
                  </span>
                </div>
                {idx < STEPS.length - 1 && (
                  <div className={cn('h-0.5 flex-1 mx-2 rounded-full transition-colors', step > s.id ? 'bg-primary' : 'bg-border')} />
                )}
              </React.Fragment>
            );
          })}
        </div>

        {/* Main card */}
        <div className="rounded-2xl border bg-card p-6 sm:p-8 shadow-sm">
          {step === 1 && (
            <div className="space-y-5">
              <div>
                <h2 className="text-lg font-semibold">Organization Configuration</h2>
                <p className="text-sm text-muted-foreground">Set up your company identity, logo, and regional preferences.</p>
              </div>

              <div className="flex items-center gap-4">
                <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border bg-muted">
                  {form.organizationLogoPath ? (
                    <img src={form.organizationLogoPath} alt="Org logo" className="h-full w-full object-contain" />
                  ) : (
                    <Building2 className="h-7 w-7 text-muted-foreground" />
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="logo-upload" className="block">Organization Logo (optional)</Label>
                  <div className="flex items-center gap-2">
                    <label
                      htmlFor="logo-upload"
                      className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border bg-background px-3 text-xs font-medium hover:bg-accent"
                    >
                      {uploadingLogo ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                      Upload PNG/JPG
                    </label>
                    <input
                      id="logo-upload"
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="hidden"
                      onChange={handleLogoUpload}
                    />
                    {form.organizationLogoPath && (
                      <Button variant="ghost" size="sm" onClick={() => update('organizationLogoPath', '')}>
                        Remove
                      </Button>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2 space-y-1.5">
                  <Label>Organization Name *</Label>
                  <Input
                    placeholder="Acme Technologies Inc."
                    value={form.organizationName}
                    onChange={(e) => {
                      update('organizationName', e.target.value);
                      if (!form.organizationShortName) {
                        const short = e.target.value
                          .split(/\s+/)
                          .filter(Boolean)
                          .slice(0, 2)
                          .map((w) => w[0])
                          .join('')
                          .toUpperCase();
                        update('organizationShortName', short);
                      }
                    }}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Short Name *</Label>
                  <Input
                    placeholder="ACME"
                    value={form.organizationShortName}
                    onChange={(e) => update('organizationShortName', e.target.value)}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label>Contact Email (optional)</Label>
                  <Input
                    type="email"
                    placeholder="it-support@company.com"
                    value={form.contactEmail}
                    onChange={(e) => update('contactEmail', e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Timezone</Label>
                  <Select value={form.timezone} onValueChange={(v) => update('timezone', v)}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {TIMEZONES.map((tz) => (
                        <SelectItem key={tz} value={tz}>
                          {tz}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label>Date Format</Label>
                  <Select value={form.dateFormat} onValueChange={(v) => update('dateFormat', v)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="YYYY-MM-DD">YYYY-MM-DD (2026-12-26)</SelectItem>
                      <SelectItem value="DD/MM/YYYY">DD/MM/YYYY (26/12/2026)</SelectItem>
                      <SelectItem value="MM/DD/YYYY">MM/DD/YYYY (12/26/2026)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>Time Format</Label>
                  <Select value={form.timeFormat} onValueChange={(v) => update('timeFormat', v)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="HH:mm">24-hour (14:30)</SelectItem>
                      <SelectItem value="hh:mm a">12-hour (02:30 PM)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>Description (optional)</Label>
                <Textarea
                  placeholder="Brief description of your organization's IT asset portal..."
                  value={form.description}
                  onChange={(e) => update('description', e.target.value)}
                />
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-5">
              <div>
                <h2 className="text-lg font-semibold">Initial Super Administrator</h2>
                <p className="text-sm text-muted-foreground">
                  This account receives unrestricted administrative access to configure AssetFlow.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label>Full Name *</Label>
                  <Input
                    placeholder="Alex Rivera"
                    value={form.adminFullName}
                    onChange={(e) => update('adminFullName', e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Username *</Label>
                  <Input
                    placeholder="admin"
                    value={form.adminUsername}
                    onChange={(e) => update('adminUsername', e.target.value)}
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Email Address *</Label>
                <Input
                  type="email"
                  placeholder="alex.rivera@company.com"
                  value={form.adminEmail}
                  onChange={(e) => update('adminEmail', e.target.value)}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label>Password * (min 8 chars)</Label>
                  <Input
                    type="password"
                    placeholder="••••••••"
                    value={form.adminPassword}
                    onChange={(e) => update('adminPassword', e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Confirm Password *</Label>
                  <Input
                    type="password"
                    placeholder="••••••••"
                    value={form.adminConfirmPassword}
                    onChange={(e) => update('adminConfirmPassword', e.target.value)}
                  />
                </div>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-5">
              <div>
                <h2 className="text-lg font-semibold">Application Configuration</h2>
                <p className="text-sm text-muted-foreground">Customize defaults. All settings can be changed later in Admin Settings.</p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label>Application Name</Label>
                  <Input value={form.appName} onChange={(e) => update('appName', e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label>Default Supervisor Monitoring</Label>
                  <Select
                    value={form.defaultMonitoringMode}
                    onValueChange={(v) => update('defaultMonitoringMode', v)}
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="RESTRICTED">Restricted Group Monitoring</SelectItem>
                      <SelectItem value="GLOBAL">Global Monitoring</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label>Session Timeout (minutes)</Label>
                  <Input
                    type="number"
                    min={15}
                    max={10080}
                    value={form.sessionTimeoutMinutes}
                    onChange={(e) => update('sessionTimeoutMinutes', Number(e.target.value))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Max Concurrent Sessions / User</Label>
                  <Input
                    type="number"
                    min={1}
                    max={20}
                    value={form.maxSessionsPerUser}
                    onChange={(e) => update('maxSessionsPerUser', Number(e.target.value))}
                  />
                </div>
              </div>

              <div className="divide-y rounded-xl border bg-muted/20 px-4">
                <div className="flex items-center justify-between py-3">
                  <div>
                    <p className="text-sm font-medium">Include default IT asset categories</p>
                    <p className="text-xs text-muted-foreground">Laptops, Desktops, Monitors, Keyboards, Headsets, etc.</p>
                  </div>
                  <Switch
                    checked={form.includeDefaultCategories}
                    onCheckedChange={(v) => update('includeDefaultCategories', v)}
                  />
                </div>
                <div className="flex items-center justify-between py-3">
                  <div>
                    <p className="text-sm font-medium">Request workflow notifications</p>
                    <p className="text-xs text-muted-foreground">Alert on submissions, approvals, and rejections</p>
                  </div>
                  <Switch
                    checked={form.notifOnRequestEvents}
                    onCheckedChange={(v) => update('notifOnRequestEvents', v)}
                  />
                </div>
                <div className="flex items-center justify-between py-3">
                  <div>
                    <p className="text-sm font-medium">Asset lifecycle notifications</p>
                    <p className="text-xs text-muted-foreground">Alert on assignment, reassignment, and status changes</p>
                  </div>
                  <Switch
                    checked={form.notifOnAssetEvents}
                    onCheckedChange={(v) => update('notifOnAssetEvents', v)}
                  />
                </div>
                <div className="flex items-center justify-between py-3">
                  <div>
                    <p className="text-sm font-medium">Chat message notifications</p>
                    <p className="text-xs text-muted-foreground">Notify recipients when new internal messages arrive</p>
                  </div>
                  <Switch
                    checked={form.notifOnChatMessage}
                    onCheckedChange={(v) => update('notifOnChatMessage', v)}
                  />
                </div>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-5">
              <div>
                <h2 className="text-lg font-semibold">Review & Complete Installation</h2>
                <p className="text-sm text-muted-foreground">
                  Once saved, this setup wizard is permanently locked and you will be redirected to the Admin Dashboard.
                </p>
              </div>
              <div className="rounded-xl border bg-muted/20 p-4 space-y-3 text-sm">
                <div className="flex justify-between gap-4">
                  <span className="text-muted-foreground">Organization</span>
                  <span className="font-medium text-right">{form.organizationName} ({form.organizationShortName})</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-muted-foreground">Application Name</span>
                  <span className="font-medium">{form.appName}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-muted-foreground">Timezone / Format</span>
                  <span className="font-medium">{form.timezone} · {form.dateFormat}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-muted-foreground">Super Admin</span>
                  <span className="font-medium text-right">{form.adminFullName} ({form.adminUsername})</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-muted-foreground">Admin Email</span>
                  <span className="font-medium">{form.adminEmail}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-muted-foreground">Session Policy</span>
                  <span className="font-medium">{form.sessionTimeoutMinutes} min · max {form.maxSessionsPerUser} sessions</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-muted-foreground">Default Monitoring Mode</span>
                  <span className="font-medium">{form.defaultMonitoringMode}</span>
                </div>
              </div>
            </div>
          )}

          {/* Actions */}
          <div className="mt-8 flex items-center justify-between pt-4 border-t">
            <Button variant="outline" onClick={() => setStep((s) => Math.max(1, s - 1))} disabled={step === 1 || submitting}>
              <ChevronLeft className="h-4 w-4" /> Back
            </Button>
            {step < 4 ? (
              <Button onClick={handleNext}>
                Continue <ChevronRight className="h-4 w-4" />
              </Button>
            ) : (
              <Button onClick={handleComplete} disabled={submitting}>
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Initializing...
                  </>
                ) : (
                  <>
                    <Rocket className="h-4 w-4" /> Finish Setup
                  </>
                )}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
