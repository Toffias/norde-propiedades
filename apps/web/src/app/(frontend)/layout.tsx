import './globals.css';

import { ThemeProvider } from '@norde/ui/components/theme-provider';
import type { Metadata, Viewport } from 'next';
import { Suspense, ViewTransition, type ReactNode } from 'react';

import { isChatEnabled, SiteChat } from '../../components/chat/site-chat';
import { FeaturedDevelopment } from '../../components/developments/featured-development';
import { SiteFooter } from '../../components/layout/site-footer';
import { SiteHeader } from '../../components/layout/site-header';
import { SiteSplash } from '../../components/layout/site-splash';
import { SiteTopBar } from '../../components/layout/site-top-bar';
import { WhatsAppFloat } from '../../components/layout/whatsapp-float';
import { JsonLdScript } from '../../components/seo/json-ld-script';
import { BUSINESS, SITE_TITLE } from '../../constants/business';
import { organizationSchema, websiteSchema } from '../../lib/seo/json-ld';
import { buildMetadata } from '../../lib/seo/metadata';
import { routes } from '../../lib/seo/routes';
import { getSiteUrl } from '../../lib/site-url';

export function generateMetadata(): Metadata {
  // Valores por defecto (OG, Twitter). El canonical lo define cada página: no se hereda.
  const { alternates: _canonical, ...defaults } = buildMetadata({
    title: SITE_TITLE,
    path: routes.home(),
  });
  return {
    ...defaults,
    metadataBase: new URL(getSiteUrl()),
    title: { default: SITE_TITLE, template: `%s | ${BUSINESS.name}` },
    applicationName: BUSINESS.name,
    formatDetection: { telephone: false },
    // Google Search Console: verifica la propiedad del sitio (Core Web Vitals, indexación).
    verification: { google: 'RV4uA9OIHkvp2cfngbYA6gUoO3FAIDQIzLHn-Mrhkmg' },
  };
}

export const viewport: Viewport = {
  themeColor: [
    // Los `--background` de themes/web.css.
    { media: '(prefers-color-scheme: light)', color: '#faf7f2' },
    { media: '(prefers-color-scheme: dark)', color: '#171412' },
  ],
};

export default function FrontendLayout({ children }: { readonly children: ReactNode }) {
  const siteUrl = getSiteUrl();

  return (
    // `data-scroll-behavior`: el scroll suave es para los anclas; al cambiar de página, Next salta.
    <html lang="es-AR" data-scroll-behavior="smooth" suppressHydrationWarning>
      <body className="flex min-h-dvh flex-col">
        <JsonLdScript data={[organizationSchema(siteUrl), websiteSchema(siteUrl)]} />
        <ThemeProvider>
          {/* Primero en el body: tapa el contenido desde el primer pintado. */}
          <SiteSplash />
          <a
            href="#contenido"
            className="bg-primary text-primary-foreground sr-only z-50 rounded-md px-4 py-2 focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
          >
            Saltar al contenido
          </a>
          <SiteHeader topBar={<SiteTopBar />} />
          <main id="contenido" className="flex-1">
            {/* Al navegar, el contenido viejo se funde con el nuevo en vez de cortar de golpe. */}
            <ViewTransition>{children}</ViewTransition>
          </main>
          <SiteFooter />
          {/* Con el chat de IA, su burbuja reemplaza al botón de WhatsApp: un solo botón flotante. */}
          {isChatEnabled() ? <SiteChat /> : <WhatsAppFloat />}
          {/* El emprendimiento destacado en el panel: ventana de bienvenida, una vez por sesión. */}
          <Suspense fallback={null}>
            <FeaturedDevelopment />
          </Suspense>
        </ThemeProvider>
      </body>
    </html>
  );
}
