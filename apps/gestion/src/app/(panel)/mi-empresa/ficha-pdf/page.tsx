import { FileTextIcon } from 'lucide-react';
import { SectionCard } from '@norde/ui/components/section-card';
import type { Metadata } from 'next';

import { PdfOptionsForm } from '../../../../features/settings/components/pdf-options-form';
import { loadCompanySettings } from '../../../../features/settings/queries';
import { ForbiddenSection } from '../../../../features/shell/components/forbidden-section';

export const metadata: Metadata = { title: 'Ficha y PDF' };

export default async function PdfSettingsPage() {
  const loaded = await loadCompanySettings();
  if (!loaded.ok) {
    return <ForbiddenSection />;
  }

  return (
    <SectionCard title="Qué muestra la ficha y el PDF" icon={FileTextIcon}>
      <PdfOptionsForm options={loaded.settings.pdfOptions} disabled={!loaded.canUpdate} />
    </SectionCard>
  );
}
