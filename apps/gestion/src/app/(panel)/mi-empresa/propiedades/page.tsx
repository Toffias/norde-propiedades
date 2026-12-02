import { BookmarkCheckIcon, Columns3Icon, HouseIcon, SlidersHorizontalIcon } from 'lucide-react';
import { ListCustomAttributesQuerySchema } from '@norde/core/properties/contracts';
import { Card } from '@norde/ui/components/card';
import { ErrorState } from '@norde/ui/components/error-state';
import { SectionCard } from '@norde/ui/components/section-card';
import type { Metadata } from 'next';

import { companyFeatures } from '../../../../config/env';
import { getContainer } from '../../../../container';
import { CustomAttributesSettings } from '../../../../features/properties/components/custom-attributes-settings';
import { GridColumnsForm } from '../../../../features/properties/components/grid-columns-form';
import { PropertyTypesSettings } from '../../../../features/properties/components/property-types-settings';
import { LogoUploader } from '../../../../features/settings/components/logo-uploader';
import { loadCompanySettings } from '../../../../features/settings/queries';
import { ForbiddenSection } from '../../../../features/shell/components/forbidden-section';
import { messageForError } from '../../../../lib/errors';
import { parseListParams, type SearchParams } from '../../../../lib/list-params';
import { requireSession } from '../../../../lib/session';

export const metadata: Metadata = { title: 'Configuración de propiedades' };

export default async function PropertySettingsPage({
  searchParams,
}: {
  readonly searchParams: Promise<SearchParams>;
}) {
  const { actor } = await requireSession();
  const { value: query } = parseListParams(ListCustomAttributesQuerySchema, await searchParams);
  const { properties } = getContainer();
  const showAttributes = companyFeatures().customAttributes;
  const [result, attributes, company] = await Promise.all([
    properties.getPropertyConfiguration.execute(actor),
    showAttributes ? properties.listCustomAttributes.execute(query, actor) : undefined,
    loadCompanySettings(),
  ]);
  if (result.isErr()) {
    return <ForbiddenSection />;
  }
  const disabled = !actor.can('settings:update');

  return (
    <div className="flex flex-col gap-5">
      <SectionCard title="Columnas del buscador" icon={Columns3Icon}>
        <GridColumnsForm columns={result.value.gridColumns} disabled={disabled} />
      </SectionCard>
      <SectionCard title="Tipos de propiedad" icon={HouseIcon}>
        <PropertyTypesSettings types={result.value.types} disabled={disabled} />
      </SectionCard>
      {company.ok && (
        <SectionCard title="Portada de las reservadas" icon={BookmarkCheckIcon}>
          <div className="flex flex-col gap-3">
            <p className="text-sm text-muted-foreground">
              Una propiedad reservada sigue en la web con este banner sobre su foto de portada. Al
              volver a disponible, la portada vuelve a la original. Si cambiás el banner, las
              portadas se regeneran en unos minutos.
            </p>
            <LogoUploader
              which="reserved-banner"
              hasLogo={company.settings.reservedBanner.hasImage}
              version={company.settings.reservedBanner.version ?? ''}
              disabled={!company.canUpdate}
            />
          </div>
        </SectionCard>
      )}
      {attributes !== undefined && (
        <div className="flex flex-col gap-2">
          <h2 className="flex items-center gap-2 text-base font-bold">
            <SlidersHorizontalIcon className="size-4 shrink-0 text-foreground" aria-hidden />
            Atributos personalizados
          </h2>
          <p className="text-sm text-muted-foreground">
            Datos que Norde agrega a la ficha además de los estándar (ej. &quot;Vista al río&quot;).
          </p>
          <Card className="gap-0 overflow-hidden p-0">
            {attributes.isErr() ? (
              <ErrorState
                title="No pudimos cargar los atributos"
                description={messageForError(attributes.error)}
              />
            ) : (
              <CustomAttributesSettings page={attributes.value} disabled={disabled} />
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
