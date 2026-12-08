import { KeyRoundIcon } from 'lucide-react';
import type { Metadata } from 'next';

import { UnderConstructionSection } from '../../../features/shell/components/under-construction-section';

export const metadata: Metadata = { title: 'Alquileres' };

export default function RentalsPage() {
  return (
    <UnderConstructionSection
      href="/alquileres"
      icon={KeyRoundIcon}
      title="Alquileres"
      subtitle="Los contratos de alquiler que administra Norde"
    />
  );
}
