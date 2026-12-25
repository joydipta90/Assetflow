import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, FileSpreadsheet } from 'lucide-react';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';

const REPORT_TYPES = [
  { key: 'inventory', label: 'Asset Inventory' },
  { key: 'deployments', label: 'Deployment Duration' },
  { key: 'employee-allocation', label: 'Employee Allocation' },
  { key: 'department-allocation', label: 'Department Allocation' },
  { key: 'requests', label: 'Asset Requests' },
  { key: 'maintenance', label: 'Maintenance History' },
];

export default function Reports() {
  const [type, setType] = useState('inventory');

  const { data, isLoading } = useQuery({
    queryKey: ['report', type],
    queryFn: () => api.get(`/api/reports/data/${type}`),
  });

  const columns = data?.columns || [];
  const rows = data?.rows || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Reports & Exports</h1>
          <p className="text-sm text-muted-foreground">Live operational reports with one-click CSV and Excel export.</p>
        </div>
        <div className="flex gap-2">
          <a href={`/api/reports/export/${type}?format=csv`}>
            <Button variant="outline" size="sm"><Download className="h-4 w-4" /> Export CSV</Button>
          </a>
          <a href={`/api/reports/export/${type}?format=xlsx`}>
            <Button size="sm"><FileSpreadsheet className="h-4 w-4" /> Export Excel</Button>
          </a>
        </div>
      </div>

      <Tabs value={type} onValueChange={setType}>
        <TabsList>
          {REPORT_TYPES.map((r) => (
            <TabsTrigger key={r.key} value={r.key}>{r.label}</TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          {isLoading ? (
            <p className="p-10 text-center text-sm text-muted-foreground">Generating report...</p>
          ) : rows.length === 0 ? (
            <p className="p-10 text-center text-sm text-muted-foreground">No records available for this report yet.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="border-b bg-muted/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
                <tr>
                  {columns.map((c: any) => (
                    <th key={c.key} className="px-4 py-3 whitespace-nowrap">{c.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {rows.map((row: any, idx: number) => (
                  <tr key={idx} className="hover:bg-muted/30">
                    {columns.map((c: any) => (
                      <td key={c.key} className="px-4 py-2.5 text-xs whitespace-nowrap">{String(row[c.key] ?? '—')}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        {rows.length > 0 && (
          <div className="border-t px-4 py-2.5 text-xs text-muted-foreground">
            Showing {rows.length} record{rows.length !== 1 ? 's' : ''}
          </div>
        )}
      </Card>
    </div>
  );
}
