import { redirect } from 'next/navigation';

import { loadAllowedPaths } from '../../../features/shell/queries';
import { firstCompanyPath } from '../../../features/shell/route-access';

// La primera sección de Mi empresa que puede abrir (sin ninguna, Datos, que le dice que no puede).
export default async function CompanyPage() {
  const first = firstCompanyPath(await loadAllowedPaths());
  redirect(first ?? '/mi-empresa/general');
}
