import type { SourceAppraisal } from '@norde/core/appraisals/contracts';
import type {
  FeatureRow,
  PanelPropertyDetail,
  PortalRequiredFieldValue,
  PropertyAttributeValue,
} from '@norde/core/properties/contracts';

import type { DetailPermissions } from './permissions';
import {
  CharacteristicsSection,
  CustomAttributesSection,
  DealSection,
  FeaturesSection,
} from './sections-attributes';
import { InternalSection } from './sections-internal';
import {
  DescriptionSection,
  LocationSection,
  MapSection,
  OperationsSection,
} from './sections-listing';

/** La pestaña Detalles: cada bloque se edita en el lugar con su propio caso de uso. */
export function DetailSections({
  detail,
  sourceAppraisal,
  permissions,
  visibleAttributes,
  catalog,
  catalogTruncated,
  showCustomAttributes,
  showInternalExtras,
  portalRequired,
  aiDescription,
}: {
  readonly detail: PanelPropertyDetail;
  readonly sourceAppraisal: SourceAppraisal | undefined;
  readonly permissions: DetailPermissions;
  readonly visibleAttributes: readonly PropertyAttributeValue[];
  readonly catalog: readonly FeatureRow[];
  readonly catalogTruncated: boolean;
  /** Los atributos personalizados están ocultos mientras Norde no los use (#50). */
  readonly showCustomAttributes: boolean;
  /** Comisión, tasadores, mantenimiento y llaves: ocultos mientras Norde no los use (#268). */
  readonly showInternalExtras: boolean;
  /** Lo que los portales exigen para este tipo (#268): "(obligatorio)" y aviso al guardar. */
  readonly portalRequired: readonly PortalRequiredFieldValue[];
  /** "Completar con IA" en la descripción (#268). */
  readonly aiDescription: boolean;
}) {
  const canEdit = permissions.edit;
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <OperationsSection
        detail={detail}
        canEdit={canEdit}
        showCommission={showInternalExtras}
        portalRequired={portalRequired}
      />
      <DealSection detail={detail} canEdit={canEdit} visible={visibleAttributes} />
      <div className="lg:col-span-2">
        <CharacteristicsSection
          detail={detail}
          canEdit={canEdit}
          visible={visibleAttributes}
          portalRequired={portalRequired}
        />
      </div>
      <LocationSection detail={detail} canEdit={canEdit} portalRequired={portalRequired} />
      <MapSection detail={detail} />
      <InternalSection
        detail={detail}
        sourceAppraisal={sourceAppraisal}
        canEdit={canEdit}
        canChangeProducer={permissions.changeProducer}
        showExtras={showInternalExtras}
      />
      <FeaturesSection
        detail={detail}
        canEdit={canEdit}
        visible={visibleAttributes}
        catalog={catalog}
        truncated={catalogTruncated}
      />
      <div className="lg:col-span-2">
        <DescriptionSection
          detail={detail}
          canEdit={canEdit}
          portalRequired={portalRequired}
          aiDescription={aiDescription}
        />
      </div>
      {showCustomAttributes && <CustomAttributesSection detail={detail} canEdit={canEdit} />}
    </div>
  );
}
