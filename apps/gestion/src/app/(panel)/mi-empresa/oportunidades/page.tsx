import { ArrowRightLeftIcon, CircleSlashIcon, KanbanIcon, WorkflowIcon } from 'lucide-react';
import { SectionCard } from '@norde/ui/components/section-card';
import type { Metadata } from 'next';

import { getContainer } from '../../../../container';
import { CloseReasonsSettings } from '../../../../features/opportunities/components/close-reasons-settings';
import { OpportunityRulesForm } from '../../../../features/opportunities/components/opportunity-rules-form';
import { OpportunityStagesSettings } from '../../../../features/opportunities/components/opportunity-stages-settings';
import { OpportunityStateMapper } from '../../../../features/opportunities/components/opportunity-state-mapper';
import { ForbiddenSection } from '../../../../features/shell/components/forbidden-section';
import { requireSession } from '../../../../lib/session';

export const metadata: Metadata = { title: 'Configuración de oportunidades' };

export default async function OpportunitySettingsPage() {
  const { actor } = await requireSession();
  const result = await getContainer().clients.getOpportunityConfiguration.execute(actor);
  if (result.isErr()) {
    return <ForbiddenSection />;
  }
  const config = result.value;
  const disabled = !actor.can('settings:update');

  return (
    <div className="flex flex-col gap-5">
      <SectionCard title="Estados" icon={KanbanIcon}>
        <OpportunityStagesSettings stages={config.stages} disabled={disabled} />
      </SectionCard>
      <SectionCard title="Mapeador de estados" icon={ArrowRightLeftIcon}>
        <OpportunityStateMapper
          stages={config.stages}
          tokkoStates={config.tokkoStates}
          disabled={disabled}
        />
      </SectionCard>
      <SectionCard title="Motivos de cierre" icon={CircleSlashIcon}>
        <CloseReasonsSettings reasons={config.closeReasons} disabled={disabled} />
      </SectionCard>
      <SectionCard title="Reglas automáticas" icon={WorkflowIcon}>
        <OpportunityRulesForm
          key={JSON.stringify(config.rules)}
          config={config}
          disabled={disabled}
        />
      </SectionCard>
    </div>
  );
}
