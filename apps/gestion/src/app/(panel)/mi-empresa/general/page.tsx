import { Building2Icon } from 'lucide-react';
import { SectionCard } from '@norde/ui/components/section-card';
import type { Metadata } from 'next';

import { GeneralSettingsForm } from '../../../../features/settings/components/general-settings-form';
import { LogoUploader } from '../../../../features/settings/components/logo-uploader';
import { loadCompanySettings } from '../../../../features/settings/queries';
import { ForbiddenSection } from '../../../../features/shell/components/forbidden-section';

export const metadata: Metadata = { title: 'Mi empresa' };

export default async function GeneralSettingsPage() {
  const loaded = await loadCompanySettings();
  if (!loaded.ok) {
    return <ForbiddenSection />;
  }
  const { settings, canUpdate } = loaded;

  return (
    <SectionCard title="Datos de la empresa" icon={Building2Icon}>
      <div className="flex flex-col gap-5 md:flex-row md:gap-8">
        <div className="flex shrink-0 flex-col gap-5">
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">Logo</span>
            <LogoUploader
              which="company"
              hasLogo={settings.hasLogo}
              version={settings.logoVersion ?? ''}
              disabled={!canUpdate}
            />
          </div>
          <div className="flex flex-col gap-2">
            <div className="flex flex-col">
              <span className="text-sm font-medium">Logo para fondos oscuros</span>
              <span className="max-w-60 text-xs text-muted-foreground">
                Tema oscuro de la web y menú lateral del panel. Sin cargar, se usa el logo.
              </span>
            </div>
            <LogoUploader
              which="company-dark"
              hasLogo={settings.hasDarkLogo}
              version={settings.darkLogoVersion ?? ''}
              disabled={!canUpdate}
            />
          </div>
        </div>
        <div className="border-t border-border md:border-t-0 md:border-l" />
        <div className="min-w-0 flex-1">
          <GeneralSettingsForm settings={settings} disabled={!canUpdate} />
        </div>
      </div>
    </SectionCard>
  );
}
