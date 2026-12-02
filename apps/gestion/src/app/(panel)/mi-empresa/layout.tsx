import type { ReactNode } from 'react';

import { companyFeatures } from '../../../config/env';
import { CompanyTabs } from '../../../features/identity/components/company-tabs';
import { loadAllowedPaths } from '../../../features/shell/queries';

export default async function CompanyLayout({ children }: { readonly children: ReactNode }) {
  // Las pestañas muestran solo las secciones que puede abrir; cada una lo vuelve a decidir.
  const allowed = await loadAllowedPaths();

  return (
    <div className="flex flex-col gap-5">
      <CompanyTabs features={companyFeatures()} allowedPaths={allowed} />
      {children}
    </div>
  );
}
