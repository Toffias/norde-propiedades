import { WalletIcon } from 'lucide-react';
import type { Metadata } from 'next';

import { UnderConstructionSection } from '../../../features/shell/components/under-construction-section';

export const metadata: Metadata = { title: 'Caja' };

export default function CashPage() {
  return (
    <UnderConstructionSection
      href="/caja"
      icon={WalletIcon}
      title="Caja"
      subtitle="Los movimientos de las cajas de la oficina"
    />
  );
}
