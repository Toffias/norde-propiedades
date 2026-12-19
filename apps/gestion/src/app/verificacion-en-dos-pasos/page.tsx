import { requiresTwoFactor } from '@norde/core/identity';
import { PublicLayout } from '@norde/ui/components/public-layout';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { RequiredTwoFactorSetup } from '../../features/identity/components/required-two-factor-setup';
import { requireSession } from '../../lib/session';

export const metadata: Metadata = { title: 'Verificación en dos pasos' };

// Fuera del layout del panel: ahí se redirige acá al administrador que todavía no activó la
// verificación en dos pasos (ADR 0063). Hasta activarla, su sesión no tiene permisos.
export default async function RequiredTwoFactorPage() {
  const { profile } = await requireSession();
  if (profile.mustChangePassword) redirect('/cambiar-contrasena');
  if (!profile.mustSetUpTwoFactor) redirect('/');

  return (
    <PublicLayout>
      <RequiredTwoFactorSetup
        email={profile.email}
        required={requiresTwoFactor(profile.roles.map((role) => role.key))}
      />
    </PublicLayout>
  );
}
