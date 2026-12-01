import { Card } from '@norde/ui/components/card';
import { DataTableSkeleton } from '@norde/ui/components/data-table';
import { KpiCard } from '@norde/ui/components/kpi-card';

export default function AiLogsLoading() {
  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {['Gasto', 'Turnos', 'WhatsApp', 'Chat'].map((label) => (
          <KpiCard key={label} label={label} value={null} loading />
        ))}
      </div>
      <Card className="gap-0 overflow-hidden p-0">
        <DataTableSkeleton />
      </Card>
    </div>
  );
}
