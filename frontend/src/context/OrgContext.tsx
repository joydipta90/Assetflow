import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from '@/lib/api';

export interface OrgSummary {
  name: string;
  shortName: string;
  logoPath: string | null;
  timezone: string;
  dateFormat: string;
  timeFormat: string;
  description: string | null;
}

interface OrgContextValue {
  loading: boolean;
  setupCompleted: boolean;
  appName: string;
  organization: OrgSummary | null;
  refreshSetupStatus: () => Promise<void>;
}

const OrgContext = createContext<OrgContextValue | null>(null);

export function OrgProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [setupCompleted, setSetupCompleted] = useState(false);
  const [appName, setAppName] = useState('AssetFlow');
  const [organization, setOrganization] = useState<OrgSummary | null>(null);

  const refreshSetupStatus = useCallback(async () => {
    try {
      const data = await api.get('/api/setup/status');
      setSetupCompleted(Boolean(data.setupCompleted));
      setAppName(data.appName || 'AssetFlow');
      setOrganization(data.organization || null);
      if (data.appName) {
        document.title = data.organization?.name
          ? `${data.appName} — ${data.organization.name}`
          : `${data.appName} — Enterprise IT Asset Management`;
      }
    } catch {
      // Keep default state on network error
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshSetupStatus();
  }, [refreshSetupStatus]);

  return (
    <OrgContext.Provider value={{ loading, setupCompleted, appName, organization, refreshSetupStatus }}>
      {children}
    </OrgContext.Provider>
  );
}

export function useOrg() {
  const ctx = useContext(OrgContext);
  if (!ctx) throw new Error('useOrg must be used within OrgProvider');
  return ctx;
}
