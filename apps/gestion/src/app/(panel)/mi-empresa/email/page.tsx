import { MailIcon, SendIcon } from 'lucide-react';
import { SectionCard } from '@norde/ui/components/section-card';
import type { Metadata } from 'next';

import {
  EmailSenderForm,
  TestEmailForm,
} from '../../../../features/settings/components/email-settings-form';
import { loadCompanySettings } from '../../../../features/settings/queries';
import { ForbiddenSection } from '../../../../features/shell/components/forbidden-section';

export const metadata: Metadata = { title: 'Email' };

export default async function EmailSettingsPage() {
  const loaded = await loadCompanySettings();
  if (!loaded.ok) {
    return <ForbiddenSection />;
  }

  return (
    <div className="flex flex-col gap-5">
      <SectionCard title="Remitente de los emails" icon={MailIcon}>
        <EmailSenderForm sender={loaded.settings.emailSender} disabled={!loaded.canUpdate} />
      </SectionCard>
      <SectionCard title="Probar el envío" icon={SendIcon}>
        <div className="flex flex-col gap-3">
          <p className="text-sm leading-normal text-muted-foreground">
            Los emails salen por Resend, con la dirección y la clave que se configuran en el
            servidor. Mandá una prueba para verificar que llegan.
          </p>
          <TestEmailForm disabled={!loaded.canUpdate} />
        </div>
      </SectionCard>
    </div>
  );
}
