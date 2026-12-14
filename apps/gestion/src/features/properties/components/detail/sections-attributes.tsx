'use client';

import {
  CONDITION_VALUES,
  DISPOSITION_VALUES,
  ORIENTATION_VALUES,
  PARKING_KIND_VALUES,
  UpdatePropertyCharacteristicsInputSchema,
  UpdatePropertyDealInputSchema,
  UpdatePropertyFeaturesInputSchema,
  type FeatureKindValue,
  type FeatureRow,
  type PanelPropertyDetail,
  type PortalRequiredFieldValue,
  type PropertyAttributeValue,
  type UpdatePropertyCharacteristicsInput,
  type UpdatePropertyDealInput,
  type UpdatePropertyFeaturesInput,
} from '@norde/core/properties/contracts';
import { OrientationHelp } from './orientation-help';
import { Badge } from '@norde/ui/components/badge';
import { Checkbox } from '@norde/ui/components/checkbox';
import { Form } from '@norde/ui/components/form';
import { Input } from '@norde/ui/components/input';
import { Label } from '@norde/ui/components/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@norde/ui/components/select';
import {
  HandshakeIcon,
  ListChecksIcon,
  Loader2Icon,
  RulerIcon,
  SearchIcon,
  SlidersHorizontalIcon,
} from 'lucide-react';
import { useEffect, useId, useRef, useState, type SyntheticEvent } from 'react';
import { useForm, useWatch, type FieldPath } from 'react-hook-form';

import { EMPTY_VALUE, formatMoney } from '../../../../lib/format';
import { contractResolver } from '../../../../lib/form';
import {
  updatePropertyCharacteristicsAction,
  updatePropertyCustomAttributesAction,
  updatePropertyDealAction,
  updatePropertyFeaturesAction,
} from '../../detail-actions';
import { searchFeatureIdsAction } from '../../catalog-actions';
import {
  CONDITION_LABELS,
  DISPOSITION_LABELS,
  ORIENTATION_LABELS,
  PARKING_KIND_LABELS,
} from '../../detail-labels';
import { ATTRIBUTE_LABELS, FEATURE_KIND_LABELS } from '../../labels';
import {
  AmountField,
  ChecklistField,
  NumberField,
  SelectField,
  SwitchField,
  submitWith,
} from '../../../shared/components/form-fields';
import {
  Facts,
  InlineFormActions,
  InlineSection,
  type InlineFormControls,
} from '../../../shared/components/inline-section';
import { RequiredLabel, RequiredMark, usePortalRequiredConfirm } from '../portal-required';
import { centsToAmount } from './sections-listing';

const numberFormat = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 });

function count(value: number | undefined, unit = ''): string {
  return value === undefined ? EMPTY_VALUE : `${numberFormat.format(value)}${unit}`;
}

function yesNo(value: boolean): string {
  return value ? 'Sí' : 'No';
}

/** Muestra el atributo si el tipo de propiedad lo usa (Mi empresa → Propiedades). Sin configuración, todos. */
function shown(
  visible: readonly PropertyAttributeValue[],
  attribute: PropertyAttributeValue,
): boolean {
  return visible.length === 0 || visible.includes(attribute);
}

// ---------- Características ----------

type CharacteristicsKey = Exclude<keyof PanelPropertyDetail['characteristics'], never>;

const COUNT_FIELDS = [
  'rooms',
  'bedrooms',
  'bathrooms',
  'toilets',
  'parkingSpaces',
  'ageYears',
] as const satisfies readonly CharacteristicsKey[];
const SURFACE_FIELDS = [
  'surfaceCoveredM2',
  'surfaceSemiCoveredM2',
  'surfaceUncoveredM2',
  'surfaceTotalM2',
  'surfaceLandM2',
  'frontM',
  'depthM',
] as const satisfies readonly CharacteristicsKey[];

/** La superficie descubierta (#268) no es un atributo configurable: va con la cubierta. */
type SurfaceField = (typeof SURFACE_FIELDS)[number];
type VisibleSurface = Exclude<SurfaceField, 'surfaceUncoveredM2'>;
const visibilityOf = (key: SurfaceField): VisibleSurface =>
  key === 'surfaceUncoveredM2' ? 'surfaceCoveredM2' : key;

const SURFACE_LABELS: Readonly<Record<SurfaceField, string>> = {
  ...ATTRIBUTE_LABELS,
  surfaceUncoveredM2: 'Superficie descubierta',
};

/** El valor de un campo numérico del formulario: un número o nada. */
function meters(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** "Cubierta + semicubierta + descubierta", en centésimos (los metros van con dos decimales). */
function surfaceSum(parts: readonly (number | undefined)[]): number | undefined {
  if (parts.every((part) => part === undefined)) return undefined;
  return parts.reduce<number>((sum, part) => sum + Math.round((part ?? 0) * 100), 0) / 100;
}

export function CharacteristicsSection({
  detail,
  canEdit,
  visible,
  portalRequired,
}: {
  readonly detail: PanelPropertyDetail;
  readonly canEdit: boolean;
  readonly visible: readonly PropertyAttributeValue[];
  readonly portalRequired: readonly PortalRequiredFieldValue[];
}) {
  const c = detail.characteristics;
  // Como en el formulario: lo que un portal exige y está vacío lleva "(obligatorio)".
  const missingMark = (key: (typeof COUNT_FIELDS)[number] | SurfaceField) =>
    c[key] === undefined && portalRequired.some((wanted) => wanted === key)
      ? { mark: <RequiredMark /> }
      : {};
  const facts = [
    ...COUNT_FIELDS.filter((key) => shown(visible, key)).map((key) => ({
      label: ATTRIBUTE_LABELS[key],
      value: count(c[key], key === 'ageYears' ? ' años' : ''),
      ...missingMark(key),
    })),
    ...(shown(visible, 'parkingSpaces')
      ? [
          {
            label: 'Cochera',
            value: c.parkingKind ? PARKING_KIND_LABELS[c.parkingKind] : EMPTY_VALUE,
          },
        ]
      : []),
    ...SURFACE_FIELDS.filter((key) => shown(visible, visibilityOf(key))).map((key) => ({
      label: SURFACE_LABELS[key],
      value: count(c[key], key === 'frontM' || key === 'depthM' ? ' m' : ' m²'),
      ...missingMark(key),
    })),
    ...(shown(visible, 'orientation')
      ? [
          {
            label: 'Orientación',
            value: c.orientation ? ORIENTATION_LABELS[c.orientation] : EMPTY_VALUE,
          },
        ]
      : []),
    ...(shown(visible, 'condition')
      ? [{ label: 'Estado', value: c.condition ? CONDITION_LABELS[c.condition] : EMPTY_VALUE }]
      : []),
    ...(shown(visible, 'disposition')
      ? [
          {
            label: 'Disposición',
            value: c.disposition ? DISPOSITION_LABELS[c.disposition] : EMPTY_VALUE,
          },
        ]
      : []),
    ...(shown(visible, 'isFurnished') ? [{ label: 'Amoblado', value: yesNo(c.isFurnished) }] : []),
    ...(shown(visible, 'professionalUse')
      ? [{ label: 'Apto profesional', value: yesNo(c.professionalUse) }]
      : []),
  ];
  return (
    <InlineSection
      title="Características"
      icon={RulerIcon}
      canEdit={canEdit}
      view={<Facts items={facts} columns={3} />}
      form={(controls) => (
        <CharacteristicsForm
          detail={detail}
          visible={visible}
          controls={controls}
          portalRequired={portalRequired}
        />
      )}
    />
  );
}

/** Los campos de características que algún portal exige (#268). */
const REQUIRED_CHARACTERISTICS = [
  'surfaceTotalM2',
  'surfaceCoveredM2',
  'rooms',
  'bedrooms',
  'bathrooms',
] as const satisfies readonly (PortalRequiredFieldValue & CharacteristicsKey)[];

function CharacteristicsForm({
  detail,
  visible,
  controls,
  portalRequired,
}: {
  readonly detail: PanelPropertyDetail;
  readonly visible: readonly PropertyAttributeValue[];
  readonly controls: InlineFormControls;
  readonly portalRequired: readonly PortalRequiredFieldValue[];
}) {
  const required = usePortalRequiredConfirm();
  const isRequired = (field: string) => portalRequired.some((wanted) => wanted === field);
  const c = detail.characteristics;
  const form = useForm<UpdatePropertyCharacteristicsInput>({
    resolver: contractResolver(UpdatePropertyCharacteristicsInputSchema),
    defaultValues: { propertyId: detail.id, ...c },
  });
  const [covered, semiCovered, uncovered, parkingKind] = useWatch({
    control: form.control,
    name: ['surfaceCoveredM2', 'surfaceSemiCoveredM2', 'surfaceUncoveredM2', 'parkingKind'],
  });
  // La total se calcula sola al cambiar cubierta, semicubierta o descubierta (#268); se puede
  // corregir a mano después. Al abrir el formulario se respeta la que estaba cargada.
  const sum = surfaceSum([meters(covered), meters(semiCovered), meters(uncovered)]);
  const opened = useRef(true);
  useEffect(() => {
    if (opened.current) {
      opened.current = false;
      return;
    }
    if (sum !== undefined) form.setValue('surfaceTotalM2', sum, { shouldDirty: true });
  }, [sum, form]);
  // Sin cochera, no hay cantidad que cargar.
  useEffect(() => {
    if (parkingKind === 'none') form.setValue('parkingSpaces', 0, { shouldDirty: true });
  }, [parkingKind, form]);

  const numberField = (
    field: (typeof COUNT_FIELDS)[number] | SurfaceField,
    attribute: PropertyAttributeValue,
    label: string,
  ) =>
    shown(visible, attribute) && (
      <NumberField
        key={field}
        control={form.control}
        name={field satisfies FieldPath<UpdatePropertyCharacteristicsInput>}
        label={<RequiredLabel required={isRequired(field)}>{label}</RequiredLabel>}
        step={COUNT_FIELDS.some((count) => count === field) ? '1' : '0.01'}
        {...(field === 'surfaceTotalM2'
          ? { description: 'Se calcula sola: cubierta + semicubierta + descubierta.' }
          : {})}
      />
    );
  const countField = (field: (typeof COUNT_FIELDS)[number]) =>
    field === 'parkingSpaces'
      ? parkingKind !== 'none' && numberField(field, field, 'Cantidad de cocheras')
      : numberField(field, field, ATTRIBUTE_LABELS[field]);
  const surfaceField = (field: SurfaceField) =>
    numberField(field, visibilityOf(field), SURFACE_LABELS[field]);

  return (
    <Form {...form}>
      <form
        className="flex flex-col gap-4"
        onSubmit={submitWith(form, (values) => {
          // Lo exigido que no se muestra para este tipo no se reclama.
          const missing = REQUIRED_CHARACTERISTICS.filter(
            (field) =>
              isRequired(field) &&
              shown(visible, field) &&
              meters(values[field]) === undefined &&
              // La total se completa sola con las partes.
              !(field === 'surfaceTotalM2' && sum !== undefined),
          );
          required.guard(missing, () => {
            controls.save(
              () => updatePropertyCharacteristicsAction(values),
              'Características guardadas.',
            );
          });
        })}
      >
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          {shown(visible, 'parkingSpaces') && (
            <SelectField
              control={form.control}
              name="parkingKind"
              label="Cochera"
              options={PARKING_KIND_VALUES}
              labels={PARKING_KIND_LABELS}
              empty="Sin dato"
            />
          )}
          {COUNT_FIELDS.map(countField)}
        </div>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          {SURFACE_FIELDS.map(surfaceField)}
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          {shown(visible, 'orientation') && (
            <SelectField
              control={form.control}
              name="orientation"
              label={
                <>
                  Orientación
                  <OrientationHelp />
                </>
              }
              options={ORIENTATION_VALUES}
              labels={ORIENTATION_LABELS}
              empty="Sin dato"
            />
          )}
          {shown(visible, 'condition') && (
            <SelectField
              control={form.control}
              name="condition"
              label="Estado de conservación"
              options={CONDITION_VALUES}
              labels={CONDITION_LABELS}
              empty="Sin dato"
            />
          )}
          {shown(visible, 'disposition') && (
            <SelectField
              control={form.control}
              name="disposition"
              label="Disposición"
              options={DISPOSITION_VALUES}
              labels={DISPOSITION_LABELS}
              empty="Sin dato"
            />
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {shown(visible, 'isFurnished') && (
            <SwitchField control={form.control} name="isFurnished" label="Amoblado" />
          )}
          {shown(visible, 'professionalUse') && (
            <SwitchField control={form.control} name="professionalUse" label="Apto profesional" />
          )}
        </div>
        <InlineFormActions controls={controls} />
      </form>
      {required.dialog}
    </Form>
  );
}

// ---------- Condiciones de la operación ----------

const DEAL_FLAGS = [
  'isExclusive',
  'acceptsSwap',
  'immediateDeed',
  'hasFinancing',
  'creditEligible',
] as const satisfies readonly PropertyAttributeValue[];

export function DealSection({
  detail,
  canEdit,
  visible,
}: {
  readonly detail: PanelPropertyDetail;
  readonly canEdit: boolean;
  readonly visible: readonly PropertyAttributeValue[];
}) {
  const { deal } = detail;
  return (
    <InlineSection
      title="Condiciones de la operación"
      icon={HandshakeIcon}
      canEdit={canEdit}
      view={
        <Facts
          items={[
            ...(shown(visible, 'expenses')
              ? [
                  {
                    label: 'Expensas',
                    value:
                      deal.expensesCents === undefined
                        ? EMPTY_VALUE
                        : formatMoney({ amountCents: deal.expensesCents, currency: 'ARS' }),
                  },
                ]
              : []),
            ...DEAL_FLAGS.filter((key) => shown(visible, key)).map((key) => ({
              label: ATTRIBUTE_LABELS[key],
              value: yesNo(deal[key]),
            })),
          ]}
        />
      }
      form={(controls) => <DealForm detail={detail} visible={visible} controls={controls} />}
    />
  );
}

function DealForm({
  detail,
  visible,
  controls,
}: {
  readonly detail: PanelPropertyDetail;
  readonly visible: readonly PropertyAttributeValue[];
  readonly controls: InlineFormControls;
}) {
  const { deal } = detail;
  const form = useForm<UpdatePropertyDealInput>({
    resolver: contractResolver(UpdatePropertyDealInputSchema),
    defaultValues: {
      propertyId: detail.id,
      isExclusive: deal.isExclusive,
      acceptsSwap: deal.acceptsSwap,
      immediateDeed: deal.immediateDeed,
      hasFinancing: deal.hasFinancing,
      creditEligible: deal.creditEligible,
      expenses: centsToAmount(deal.expensesCents),
    },
  });
  return (
    <Form {...form}>
      <form
        className="flex flex-col gap-4"
        onSubmit={submitWith(form, (values) => {
          controls.save(() => updatePropertyDealAction(values), 'Condiciones guardadas.');
        })}
      >
        {shown(visible, 'expenses') && (
          <AmountField
            control={form.control}
            name="expenses"
            label="Expensas mensuales"
            prefix="$"
            description="En pesos. Vacío: sin expensas."
          />
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          {DEAL_FLAGS.filter((key) => shown(visible, key)).map((key) => (
            <SwitchField
              key={key}
              control={form.control}
              name={key}
              label={ATTRIBUTE_LABELS[key]}
            />
          ))}
        </div>
        <InlineFormActions controls={controls} />
      </form>
    </Form>
  );
}

// ---------- Servicios, ambientes y adicionales ----------

const CATALOG_ATTRIBUTE: Readonly<Record<FeatureKindValue, PropertyAttributeValue>> = {
  service: 'services',
  room: 'roomFeatures',
  amenity: 'amenities',
};

export function FeaturesSection({
  detail,
  canEdit,
  visible,
  catalog,
  truncated,
}: {
  readonly detail: PanelPropertyDetail;
  readonly canEdit: boolean;
  readonly visible: readonly PropertyAttributeValue[];
  readonly catalog: readonly FeatureRow[];
  readonly truncated: boolean;
}) {
  const kinds = (['service', 'room', 'amenity'] as const).filter((kind) =>
    shown(visible, CATALOG_ATTRIBUTE[kind]),
  );
  if (kinds.length === 0) return null;
  return (
    <InlineSection
      title="Servicios, ambientes y adicionales"
      icon={ListChecksIcon}
      canEdit={canEdit}
      view={
        <div className="flex flex-col gap-3">
          {kinds.map((kind) => {
            const items = detail.features.filter((feature) => feature.kind === kind);
            return (
              <div key={kind} className="flex flex-col gap-1.5">
                <p className="text-xs text-muted-foreground">{FEATURE_KIND_LABELS[kind]}</p>
                {items.length === 0 ? (
                  <p className="text-sm">{EMPTY_VALUE}</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {items.map((feature) => (
                      <Badge key={feature.id} variant="secondary">
                        {feature.name}
                      </Badge>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      }
      form={(controls) => (
        <FeaturesForm
          detail={detail}
          kinds={kinds}
          catalog={catalog}
          truncated={truncated}
          controls={controls}
        />
      )}
    />
  );
}

function FeaturesForm({
  detail,
  kinds,
  catalog,
  truncated,
  controls,
}: {
  readonly detail: PanelPropertyDetail;
  readonly kinds: readonly FeatureKindValue[];
  readonly catalog: readonly FeatureRow[];
  readonly truncated: boolean;
  readonly controls: InlineFormControls;
}) {
  const form = useForm<UpdatePropertyFeaturesInput>({
    resolver: contractResolver(UpdatePropertyFeaturesInputSchema),
    defaultValues: { propertyId: detail.id, featureIds: detail.features.map((f) => f.id) },
  });
  const hidden = detail.features.filter((feature) => !catalog.some((row) => row.id === feature.id));
  const search = useFeatureSearch();
  const groups = kinds.map((kind) => ({
    kind,
    options: [
      ...catalog.filter((row) => row.kind === kind),
      ...hidden.filter((feature) => feature.kind === kind),
    ]
      // Lo que busca la base: lo que no coincide se oculta, pero queda marcado si lo estaba.
      .filter((row) => search.matches === undefined || search.matches.has(row.id))
      .map((row) => ({ value: row.id, label: row.name })),
  }));
  return (
    <Form {...form}>
      <form
        className="flex flex-col gap-5"
        onSubmit={submitWith(form, (values) => {
          controls.save(() => updatePropertyFeaturesAction(values), 'Catálogo guardado.');
        })}
      >
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            aria-label="Buscar servicios, ambientes y adicionales"
            placeholder="Buscar, por ejemplo pileta"
            className="pl-8"
            value={search.text}
            onChange={(event) => {
              search.setText(event.target.value);
            }}
            onKeyDown={(event) => {
              // Enter busca; no guarda el formulario.
              if (event.key === 'Enter') event.preventDefault();
            }}
          />
          {search.loading && (
            <Loader2Icon className="absolute top-1/2 right-2.5 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />
          )}
        </div>
        {groups.every((group) => group.options.length === 0) && (
          <p className="text-sm text-muted-foreground">Nada coincide con la búsqueda.</p>
        )}
        {groups.map(
          ({ kind, options }) =>
            options.length > 0 && (
              <ChecklistField
                key={kind}
                control={form.control}
                name="featureIds"
                label={FEATURE_KIND_LABELS[kind]}
                options={options}
              />
            ),
        )}
        {truncated && (
          <p className="text-xs text-muted-foreground">
            Se muestran los primeros 100 ítems de cada tipo del catálogo de Mi empresa.
          </p>
        )}
        <InlineFormActions controls={controls} />
      </form>
    </Form>
  );
}

/** Cuánto se espera después de la última tecla para buscar en el catálogo. */
const FEATURE_SEARCH_DELAY_MS = 300;

/**
 * El buscador de la tarjeta de servicios, ambientes y adicionales: el texto y los IDs que coinciden
 * (`undefined` sin búsqueda). La búsqueda la hace la base, como en todo selector con buscador.
 */
function useFeatureSearch() {
  const [text, setText] = useState('');
  // La última respuesta, con el texto que la pidió: lo demás se deriva de ella.
  const [answer, setAnswer] = useState<{
    readonly query: string;
    readonly ids: ReadonlySet<string> | undefined;
  }>({ query: '', ids: undefined });
  const query = text.trim();
  useEffect(() => {
    if (query === '') return;
    let cancelled = false;
    const timer = setTimeout(() => {
      searchFeatureIdsAction(query)
        .then((result) => {
          // Si la búsqueda falla, se muestra todo: el formulario sigue sirviendo.
          const ids = result.ok && result.ids !== undefined ? new Set(result.ids) : undefined;
          if (!cancelled) setAnswer({ query, ids });
        })
        .catch(() => {
          if (!cancelled) setAnswer({ query, ids: undefined });
        });
    }, FEATURE_SEARCH_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);
  const matches = query === '' ? undefined : answer.ids;
  const loading = query !== '' && answer.query !== query;
  return { text, setText, matches, loading };
}

// ---------- Atributos personalizados ----------

type CustomValue = string | number | boolean | undefined;

export function CustomAttributesSection({
  detail,
  canEdit,
}: {
  readonly detail: PanelPropertyDetail;
  readonly canEdit: boolean;
}) {
  const attributes = detail.customAttributes;
  if (attributes.length === 0) return null;
  const display = (value: CustomValue) =>
    value === undefined ? EMPTY_VALUE : typeof value === 'boolean' ? yesNo(value) : String(value);
  return (
    <InlineSection
      title="Atributos personalizados"
      icon={SlidersHorizontalIcon}
      canEdit={canEdit}
      view={
        <Facts
          items={attributes.map((attribute) => ({
            label: attribute.name,
            value: display(attribute.value),
          }))}
        />
      }
      form={(controls) => <CustomAttributesForm detail={detail} controls={controls} />}
    />
  );
}

function CustomAttributesForm({
  detail,
  controls,
}: {
  readonly detail: PanelPropertyDetail;
  readonly controls: InlineFormControls;
}) {
  const id = useId();
  const [values, setValues] = useState<Readonly<Record<string, CustomValue>>>(() =>
    Object.fromEntries(detail.customAttributes.map((attribute) => [attribute.id, attribute.value])),
  );
  const NONE = '__none__';

  function submit(event: SyntheticEvent) {
    event.preventDefault();
    const entries = Object.entries(values).flatMap(([attributeId, value]) =>
      value === undefined || value === '' ? [] : [{ attributeId, value }],
    );
    controls.save(
      () => updatePropertyCustomAttributesAction({ propertyId: detail.id, values: entries }),
      'Atributos guardados.',
    );
  }

  const set = (attributeId: string, value: CustomValue) => {
    setValues((current) => ({ ...current, [attributeId]: value }));
  };

  return (
    <form className="flex flex-col gap-4" onSubmit={submit}>
      <div className="grid gap-4 sm:grid-cols-2">
        {detail.customAttributes.map((attribute) => {
          const value = values[attribute.id];
          const inputId = `${id}-${attribute.id}`;
          return (
            <div key={attribute.id} className="flex flex-col gap-1.5">
              <Label htmlFor={inputId}>
                {attribute.name}
                {!attribute.isActive && ' (desactivado)'}
              </Label>
              {attribute.kind === 'boolean' ? (
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox
                    id={inputId}
                    checked={value === true}
                    onCheckedChange={(checked) => {
                      set(attribute.id, checked === true ? true : undefined);
                    }}
                  />
                  Sí
                </label>
              ) : attribute.kind === 'select' ? (
                <Select
                  value={typeof value === 'string' ? value : NONE}
                  onValueChange={(next) => {
                    set(attribute.id, next === NONE ? undefined : next);
                  }}
                >
                  <SelectTrigger id={inputId} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Sin dato</SelectItem>
                    {attribute.options.map((option) => (
                      <SelectItem key={option} value={option}>
                        {option}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Input
                  id={inputId}
                  type={attribute.kind === 'number' ? 'number' : 'text'}
                  step="any"
                  value={value === undefined || typeof value === 'boolean' ? '' : String(value)}
                  onChange={(event) => {
                    const raw = event.target.value;
                    set(
                      attribute.id,
                      raw === '' ? undefined : attribute.kind === 'number' ? Number(raw) : raw,
                    );
                  }}
                />
              )}
            </div>
          );
        })}
      </div>
      <InlineFormActions controls={controls} />
    </form>
  );
}
