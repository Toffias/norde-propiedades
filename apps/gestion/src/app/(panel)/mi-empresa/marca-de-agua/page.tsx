import { InfoIcon, StampIcon } from 'lucide-react';
import { SectionCard } from '@norde/ui/components/section-card';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { companyFeatures } from '../../../../config/env';
import { LogoUploader } from '../../../../features/settings/components/logo-uploader';
import { WatermarkForm } from '../../../../features/settings/components/watermark-form';
import { loadCompanySettings } from '../../../../features/settings/queries';
import { ForbiddenSection } from '../../../../features/shell/components/forbidden-section';

export const metadata: Metadata = { title: 'Marca de agua' };

export default async function WatermarkPage() {
  if (!companyFeatures().watermark) notFound();
  const loaded = await loadCompanySettings();
  if (!loaded.ok) {
    return <ForbiddenSection />;
  }
  const { watermark } = loaded.settings;

  return (
    <div className="flex flex-col gap-5">
      <SectionCard title="Logo de la marca de agua" icon={StampIcon}>
        <LogoUploader
          which="watermark"
          hasLogo={watermark.hasLogo}
          version={watermark.logoVersion ?? ''}
          disabled={!loaded.canUpdate}
          removable={!watermark.enabled}
        />
      </SectionCard>
      <SectionCard title="Cómo se aplica" icon={InfoIcon}>
        {/* Con otra versión del logo o de la configuración, el formulario arranca de cero. */}
        <WatermarkForm
          key={`${watermark.logoVersion ?? ''}-${String(watermark.enabled)}`}
          watermark={watermark}
          disabled={!loaded.canUpdate}
        />
      </SectionCard>
    </div>
  );
}
