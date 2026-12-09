import { featuredDevelopment } from '../../lib/developments/queries';
import { getSiteUrl } from '../../lib/site-url';
import { whatsappHref } from '../../lib/whatsapp';
import { FeaturedDevelopmentModal } from './featured-development-modal';

/**
 * La ventana de bienvenida con el emprendimiento destacado en el panel. Sin destacado (o si dejó
 * de comercializarse) no se muestra nada.
 */
export async function FeaturedDevelopment() {
  const development = await featuredDevelopment();
  if (!development) return null;
  const whatsapp = whatsappHref(
    `Hola, me interesa el emprendimiento ${development.code}: ${development.name}. ${getSiteUrl()}${development.href}`,
  );
  return <FeaturedDevelopmentModal development={development} whatsappHref={whatsapp} />;
}
