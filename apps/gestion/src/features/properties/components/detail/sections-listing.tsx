'use client';

import {
  CURRENCIES,
  MAX_DESCRIPTION_LENGTH,
  OPERATIONS,
  UpdatePropertyDescriptionInputSchema,
  UpdatePropertyLocationInputSchema,
  UpdatePropertyOperationsInputSchema,
  type Operation,
  type PanelPropertyDetail,
  type PortalRequiredFieldValue,
  type PanelPropertyDetailOperation,
  type UpdatePropertyDescriptionInput,
  type UpdatePropertyLocationInput,
  type UpdatePropertyOperationsInput,
} from '@norde/core/properties/contracts';
import { Button } from '@norde/ui/components/button';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@norde/ui/components/form';
import { toast } from '@norde/ui/components/sonner';
import { Badge } from '@norde/ui/components/badge';
import { SectionCard } from '@norde/ui/components/section-card';
import { cn } from '@norde/ui/lib/utils';
import {
  AlertTriangleIcon,
  BanknoteIcon,
  CalendarDaysIcon,
  FileTextIcon,
  KeyRoundIcon,
  MapIcon,
  MapPinIcon,
  PlusIcon,
  TagIcon,
  Trash2Icon,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useFieldArray, useForm, useWatch } from 'react-hook-form';

import { CURRENCY_SYMBOL, EMPTY_VALUE, formatMoney } from '../../../../lib/format';
import { contractResolver } from '../../../../lib/form';
import { EntityPicker } from '../../../identity/components/entity-picker';
import { loadLocationOptions } from '../../actions';
import {
  updatePropertyDescriptionAction,
  updatePropertyLocationAction,
  updatePropertyOperationsAction,
} from '../../detail-actions';
import { CURRENCY_LABELS, OPERATION_LABELS } from '../../labels';
import {
  AmountField,
  SelectField,
  SwitchField,
  TextField,
  submitWith,
} from '../../../shared/components/form-fields';
import { Facts, InlineFormActions, InlineSection } from '../../../shared/components/inline-section';
import { RichText } from '../../../shared/components/rich-text';
import { RichTextField } from '../../../shared/components/rich-text-editor';
import {
  RequiredLabel,
  RequiredMark,
  descriptionIsEnough,
  usePortalRequiredConfirm,
} from '../portal-required';
import { AiDescriptionButton } from './ai-description-button';
import { LocationMapView } from './location-map-view';

/** Centavos → lo que se escribe en el formulario ("120000", "1500,50"). */
export function centsToAmount(cents: bigint | undefined): string {
  if (cents === undefined) return '';
  const units = (cents / 100n).toString();
  const fraction = cents % 100n;
  return fraction === 0n ? units : `${units},${fraction.toString().padStart(2, '0')}`;
}

function text(value: string | undefined): string {
  return value === undefined || value === '' ? EMPTY_VALUE : value;
}

// ---------- Mapa ----------

/** Solo lectura: las coordenadas se editan en la tarjeta Ubicación. */
export function MapSection({ detail }: { readonly detail: PanelPropertyDetail }) {
  return (
    <SectionCard title="Mapa" icon={MapIcon} bodyClassName="flex flex-1 flex-col">
      <LocationMapView
        coordinates={detail.coordinates}
        emptyMessage="Sin coordenadas: cargalas editando la Ubicación o completá la dirección para buscarlas."
      />
    </SectionCard>
  );
}

// ---------- Ubicación ----------

/**
 * Sin coordenadas la propiedad se guarda igual (al principio puede no tenerlas), pero los portales
 * las piden para publicar (Zonaprop rechaza el aviso): se avisa de antemano.
 */
function MissingCoordinates() {
  return (
    <span className="inline-flex items-start gap-1.5 text-warning-700 dark:text-warning-300">
      <AlertTriangleIcon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      Sin ubicar en el mapa: los portales la piden para publicar.
    </span>
  );
}

export function LocationSection({
  detail,
  canEdit,
  portalRequired,
}: {
  readonly detail: PanelPropertyDetail;
  readonly canEdit: boolean;
  readonly portalRequired: readonly PortalRequiredFieldValue[];
}) {
  const { address } = detail;
  const place = detail.locationPath.map((level) => level.name).join(' › ');
  const placeText =
    place === ''
      ? [address.neighborhood, address.city, address.province]
          .filter((part) => part !== '')
          .join(', ')
      : place;
  // Como en el formulario: lo que un portal exige y está vacío lleva "(obligatorio)".
  const requiredMark = (field: PortalRequiredFieldValue, missing: boolean) =>
    missing && portalRequired.includes(field) ? { mark: <RequiredMark /> } : {};
  return (
    <InlineSection
      title="Ubicación"
      icon={MapPinIcon}
      canEdit={canEdit}
      view={
        <Facts
          items={[
            {
              label: 'Dirección real (privada)',
              value: text([address.street, address.streetNumber].filter(Boolean).join(' ')),
            },
            {
              label: 'Piso y unidad',
              value: text([address.floor, address.unit].filter(Boolean).join(' · ')),
            },
            { label: 'Dirección para publicar', value: text(detail.publishAddress) },
            {
              label: 'Ubicación',
              value: text(placeText),
              ...requiredMark('location', placeText === ''),
            },
            {
              label: 'Coordenadas',
              ...requiredMark('coordinates', detail.coordinates === undefined),
              value:
                detail.coordinates === undefined ? (
                  <MissingCoordinates />
                ) : (
                  `${detail.coordinates.latitude.toFixed(5)}, ${detail.coordinates.longitude.toFixed(5)}`
                ),
            },
          ]}
        />
      }
      form={(controls) => (
        <LocationForm detail={detail} controls={controls} portalRequired={portalRequired} />
      )}
    />
  );
}

/** Lo que agrega la búsqueda en el mapa al "Ubicación guardada." (sin nada que agregar, no avisa). */
const GEOCODING_MESSAGES = {
  manual: undefined,
  found: 'Ubicación guardada. La ubicamos de nuevo en el mapa.',
  not_found: 'Ubicación guardada, pero no la encontramos en el mapa: cargá las coordenadas.',
  failed: 'Ubicación guardada. El mapa no respondió: quedaron las coordenadas anteriores.',
  unchanged: undefined,
} as const;

function LocationForm({
  detail,
  controls,
  portalRequired,
}: {
  readonly detail: PanelPropertyDetail;
  readonly controls: Parameters<Parameters<typeof InlineSection>[0]['form']>[0];
  readonly portalRequired: readonly PortalRequiredFieldValue[];
}) {
  const required = usePortalRequiredConfirm();
  const coordinatesRequired = portalRequired.includes('coordinates');
  const { address } = detail;
  const location = detail.locationPath.at(-1);
  const form = useForm<UpdatePropertyLocationInput>({
    resolver: contractResolver(UpdatePropertyLocationInputSchema),
    defaultValues: {
      propertyId: detail.id,
      street: address.street,
      streetNumber: address.streetNumber ?? '',
      floor: address.floor ?? '',
      unit: address.unit ?? '',
      locationId: detail.locationId,
      neighborhood: address.neighborhood,
      city: address.city,
      province: address.province,
      publishAddress: detail.publishAddress,
      latitude: detail.coordinates?.latitude,
      longitude: detail.coordinates?.longitude,
    },
  });
  const locationId = useWatch({ control: form.control, name: 'locationId' });

  return (
    <Form {...form}>
      <form
        className="flex flex-col gap-4"
        onSubmit={submitWith(form, (values) => {
          // Sin coordenadas, el guardado las busca con la dirección: se avisa igual por si no aparece.
          const missing =
            coordinatesRequired && values.latitude === undefined ? (['coordinates'] as const) : [];
          required.guard(missing, () => {
            controls.save(async () => {
              const result = await updatePropertyLocationAction(values);
              const geocoding =
                result.ok && result.geocoding !== undefined
                  ? GEOCODING_MESSAGES[result.geocoding]
                  : undefined;
              if (geocoding !== undefined) toast.info(geocoding);
              return result;
            }, 'Ubicación guardada.');
          });
        })}
      >
        <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
          <TextField control={form.control} name="street" label="Calle" />
          <TextField control={form.control} name="streetNumber" label="Altura" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField control={form.control} name="floor" label="Piso" />
          <TextField control={form.control} name="unit" label="Unidad" />
        </div>
        <FormField
          control={form.control}
          name="locationId"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Ubicación del catálogo</FormLabel>
              <FormControl>
                <EntityPicker
                  value={field.value}
                  initial={
                    location === undefined
                      ? undefined
                      : { value: location.id, label: location.name }
                  }
                  onChange={field.onChange}
                  loadPage={loadLocationOptions}
                  placeholder="Buscá el barrio o la localidad"
                  searchPlaceholder="Buscar ubicación"
                  clearLabel="Quitar la ubicación"
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        {locationId === undefined && (
          <div className="grid gap-4 sm:grid-cols-3">
            <TextField control={form.control} name="neighborhood" label="Barrio" />
            <TextField control={form.control} name="city" label="Localidad" />
            <TextField control={form.control} name="province" label="Provincia" />
          </div>
        )}
        <TextField
          control={form.control}
          name="publishAddress"
          label="Dirección para publicar"
          description="Vacía: se sugiere a partir de la calle y la altura."
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            control={form.control}
            name="latitude"
            label={<RequiredLabel required={coordinatesRequired}>Latitud</RequiredLabel>}
            inputMode="decimal"
          />
          <TextField
            control={form.control}
            name="longitude"
            label={<RequiredLabel required={coordinatesRequired}>Longitud</RequiredLabel>}
            inputMode="decimal"
          />
        </div>
        <p className="text-xs text-muted-foreground">
          Sin coordenadas, si cambia la dirección se ubica de nuevo en el mapa.
        </p>
        <InlineFormActions controls={controls} />
        {required.dialog}
      </form>
    </Form>
  );
}

// ---------- Operaciones ----------

const OPERATION_ICONS: Readonly<Record<Operation, LucideIcon>> = {
  sale: TagIcon,
  rent: KeyRoundIcon,
  temporary_rent: CalendarDaysIcon,
};

export function OperationsSection({
  detail,
  canEdit,
  showCommission,
  portalRequired,
}: {
  readonly detail: PanelPropertyDetail;
  readonly canEdit: boolean;
  /** La comisión está oculta mientras Norde no la use (#268); la cargada se conserva. */
  readonly showCommission: boolean;
  readonly portalRequired: readonly PortalRequiredFieldValue[];
}) {
  // La operación que se eligió agregar desde la vista: el formulario la abre ya sumada.
  const [adding, setAdding] = useState<Operation | undefined>();
  const used = new Set(detail.operations.map((operation) => operation.operation));
  const missing = canEdit ? OPERATIONS.filter((operation) => !used.has(operation)) : [];
  // Las que faltan van juntas en una sola tarjeta: con una operación cargada, entra en una fila.
  const slots = detail.operations.length + (missing.length > 0 ? 1 : 0);

  return (
    <InlineSection
      title="Operaciones y precios"
      icon={BanknoteIcon}
      canEdit={canEdit}
      bodyClassName="@container flex flex-1 flex-col"
      view={(edit) => (
        <div
          className={cn(
            'grid flex-1 auto-rows-fr grid-cols-1 gap-3',
            slots >= 2 && '@md:grid-cols-2',
            // En dos columnas, la última que queda sola ocupa el ancho: sin huecos.
            slots >= 2 && '@md:[&>:last-child:nth-child(odd)]:col-span-2',
            slots >= 3 && '@2xl:grid-cols-3 @2xl:[&>:last-child:nth-child(odd)]:col-span-1',
          )}
        >
          {detail.operations.map((operation) => (
            <OperationTile
              key={operation.operation}
              operation={operation}
              showCommission={showCommission}
              priceRequired={portalRequired.includes('price')}
            />
          ))}
          {missing.length > 0 && (
            <AddOperationsTile
              operations={missing}
              onAdd={(operation) => {
                setAdding(operation);
                edit();
              }}
            />
          )}
        </div>
      )}
      form={(controls) => (
        <OperationsForm
          detail={detail}
          adding={adding}
          onClose={setAdding}
          controls={controls}
          showCommission={showCommission}
          priceRequired={portalRequired.includes('price')}
        />
      )}
    />
  );
}

function money(cents: bigint, currency: PanelPropertyDetailOperation['currency']): string {
  return formatMoney({ amountCents: cents, currency });
}

/** Una operación: el precio grande y, abajo, el precio por m² y la comisión estimada. */
function OperationTile({
  operation,
  showCommission,
  priceRequired,
}: {
  readonly operation: PanelPropertyDetailOperation;
  readonly showCommission: boolean;
  /** Los portales no publican sin precio ni "a consultar": se marca "(obligatorio)". */
  readonly priceRequired: boolean;
}) {
  const unpriced = operation.priceCents === undefined || operation.priceOnRequest;
  const Icon = OPERATION_ICONS[operation.operation];
  return (
    <div className="flex flex-col gap-1.5 rounded-xl border border-border bg-muted/30 px-4 py-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2 text-sm font-semibold">
          <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
            <Icon className="size-3.5" aria-hidden />
          </span>
          <span className="truncate">{OPERATION_LABELS[operation.operation]}</span>
        </span>
        <span className="flex shrink-0 items-center gap-2 text-xs">
          {priceRequired && unpriced && <RequiredMark />}
          {operation.priceOnRequest && <Badge variant="outline">A consultar</Badge>}
        </span>
      </div>
      <p
        className={cn(
          'leading-none font-bold tabular-nums',
          operation.priceCents === undefined ? 'text-base text-muted-foreground' : 'text-xl',
        )}
      >
        {operation.priceCents === undefined
          ? 'Sin precio cargado'
          : money(operation.priceCents, operation.currency)}
      </p>
      <dl className="mt-auto grid grid-cols-2 gap-3 border-t border-border pt-1.5">
        <div className="flex min-w-0 flex-col gap-0.5">
          <dt className="text-xs text-muted-foreground">Por m² total</dt>
          <dd className="truncate text-sm font-medium tabular-nums">
            {operation.pricePerM2Cents === undefined
              ? EMPTY_VALUE
              : money(operation.pricePerM2Cents, operation.currency)}
          </dd>
        </div>
        {showCommission && (
          <div className="flex min-w-0 flex-col gap-0.5">
            <dt className="text-xs text-muted-foreground">
              Comisión
              {operation.commissionPct !== undefined &&
                ` ${operation.commissionPct.toLocaleString('es-AR')} %`}
            </dt>
            <dd className="truncate text-sm font-medium tabular-nums">
              {operation.estimatedCommissionCents === undefined
                ? EMPTY_VALUE
                : `≈ ${money(operation.estimatedCommissionCents, operation.currency)}`}
            </dd>
          </div>
        )}
      </dl>
    </div>
  );
}

/**
 * Las operaciones que la propiedad no ofrece, apiladas en una columna: cada una con su borde
 * punteado, repartidas en el alto de la tarjeta de al lado. Invitan a cargarlas.
 */
function AddOperationsTile({
  operations,
  onAdd,
}: {
  readonly operations: readonly Operation[];
  readonly onAdd: (operation: Operation) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      {operations.map((operation) => {
        const Icon = OPERATION_ICONS[operation];
        return (
          <button
            key={operation}
            type="button"
            onClick={() => {
              onAdd(operation);
            }}
            className="group flex flex-1 items-center gap-2.5 rounded-xl border border-dashed border-border px-3 py-2 text-left text-sm font-semibold text-muted-foreground transition-colors outline-none hover:border-primary hover:bg-primary/5 hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-muted transition-colors group-hover:bg-primary/10 group-hover:text-primary">
              <Icon className="size-3.5" aria-hidden />
            </span>
            <span className="min-w-0 flex-1 truncate">
              Agregar {OPERATION_LABELS[operation].toLowerCase()}
            </span>
            <PlusIcon
              className="size-4 shrink-0 opacity-0 transition-opacity group-hover:opacity-100"
              aria-hidden
            />
          </button>
        );
      })}
    </div>
  );
}

function OperationsForm({
  detail,
  adding,
  onClose,
  controls,
  showCommission,
  priceRequired,
}: {
  readonly detail: PanelPropertyDetail;
  readonly showCommission: boolean;
  /** Los portales no publican sin precio ni con "precio a consultar" (#268). */
  readonly priceRequired: boolean;
  /** La operación que se eligió agregar desde la vista, ya sumada al formulario. */
  readonly adding: Operation | undefined;
  /** Al cerrar el formulario (guardar o cancelar), se olvida la operación elegida. */
  readonly onClose: (adding: undefined) => void;
  readonly controls: Parameters<Parameters<typeof InlineSection>[0]['form']>[0];
}) {
  const required = usePortalRequiredConfirm();
  const form = useForm<UpdatePropertyOperationsInput>({
    resolver: contractResolver(UpdatePropertyOperationsInputSchema),
    defaultValues: {
      propertyId: detail.id,
      operations: [
        ...detail.operations.map((operation) => ({
          operation: operation.operation,
          currency: operation.currency,
          price: centsToAmount(operation.priceCents),
          priceOnRequest: operation.priceOnRequest,
          commissionPct:
            operation.commissionPct === undefined
              ? ''
              : operation.commissionPct.toString().replace('.', ','),
        })),
        ...(adding === undefined
          ? []
          : [{ operation: adding, currency: 'USD' as const, price: '', priceOnRequest: false }]),
      ],
    },
  });
  useEffect(
    () => () => {
      onClose(undefined);
    },
    [onClose],
  );
  const operations = useFieldArray({ control: form.control, name: 'operations' });
  const watched = useWatch({ control: form.control, name: 'operations' });
  const used = new Set(watched.map((operation) => operation.operation));
  const next: Operation | undefined = OPERATIONS.find((operation) => !used.has(operation));

  return (
    <Form {...form}>
      <form
        className="flex flex-col gap-4"
        onSubmit={submitWith(form, (values) => {
          const unpriced = values.operations.some(
            (operation) => operation.price === undefined || operation.priceOnRequest === true,
          );
          required.guard(priceRequired && unpriced ? ['price'] : [], () => {
            controls.save(() => updatePropertyOperationsAction(values), 'Operaciones guardadas.');
          });
        })}
      >
        {operations.fields.map((field, index) => (
          <div key={field.id} className="flex flex-col gap-3 rounded-lg border border-border p-3">
            <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
              <SelectField
                control={form.control}
                name={`operations.${index}.operation`}
                label="Operación"
                options={OPERATIONS}
                labels={OPERATION_LABELS}
              />
              <SelectField
                control={form.control}
                name={`operations.${index}.currency`}
                label="Moneda"
                options={CURRENCIES}
                labels={CURRENCY_LABELS}
              />
              <div className="flex items-end">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Quitar la operación"
                  disabled={operations.fields.length === 1}
                  onClick={() => {
                    operations.remove(index);
                  }}
                >
                  <Trash2Icon className="h-4 w-4" />
                </Button>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <AmountField
                control={form.control}
                name={`operations.${index}.price`}
                label={<RequiredLabel required={priceRequired}>Precio</RequiredLabel>}
                prefix={CURRENCY_SYMBOL[watched[index]?.currency ?? 'USD']}
                description="Vacío: sin precio cargado."
              />
              {showCommission && (
                <TextField
                  control={form.control}
                  name={`operations.${index}.commissionPct`}
                  label="Comisión (%)"
                  inputMode="decimal"
                />
              )}
            </div>
            <SwitchField
              control={form.control}
              name={`operations.${index}.priceOnRequest`}
              label="Precio a consultar"
              description="La web y los portales no muestran el precio de esta operación."
            />
          </div>
        ))}
        {next !== undefined && (
          <Button
            type="button"
            variant="outline"
            className="self-start"
            onClick={() => {
              operations.append({
                operation: next,
                currency: 'USD',
                price: '',
                priceOnRequest: false,
              });
            }}
          >
            <PlusIcon className="h-4 w-4" />
            Agregar {OPERATION_LABELS[next].toLowerCase()}
          </Button>
        )}
        <InlineFormActions controls={controls} />
        {required.dialog}
      </form>
    </Form>
  );
}

// ---------- Descripción ----------

export function DescriptionSection({
  detail,
  canEdit,
  portalRequired,
  aiDescription,
}: {
  readonly detail: PanelPropertyDetail;
  readonly canEdit: boolean;
  readonly portalRequired: readonly PortalRequiredFieldValue[];
  /** Ofrece "Completar con IA" (hay clave de OpenAI). */
  readonly aiDescription: boolean;
}) {
  return (
    <InlineSection
      title="Título y descripción"
      icon={FileTextIcon}
      canEdit={canEdit}
      view={
        <div className="flex flex-col gap-3">
          <Facts items={[{ label: 'Título para portales', value: detail.portalTitle }]} />
          <div className="flex flex-col gap-0.5">
            <p className="text-xs text-muted-foreground">
              <RequiredLabel
                required={
                  portalRequired.includes('description') && !descriptionIsEnough(detail.description)
                }
              >
                Descripción
              </RequiredLabel>
            </p>
            {detail.description === '' ? (
              <p className="text-sm">Sin descripción todavía.</p>
            ) : (
              <RichText html={detail.description} />
            )}
          </div>
        </div>
      }
      form={(controls) => (
        <DescriptionForm
          detail={detail}
          controls={controls}
          descriptionRequired={portalRequired.includes('description')}
          aiDescription={aiDescription}
        />
      )}
    />
  );
}

function DescriptionForm({
  detail,
  controls,
  descriptionRequired,
  aiDescription,
}: {
  readonly detail: PanelPropertyDetail;
  readonly controls: Parameters<Parameters<typeof InlineSection>[0]['form']>[0];
  readonly descriptionRequired: boolean;
  readonly aiDescription: boolean;
}) {
  const required = usePortalRequiredConfirm();
  // El editor no sigue cambios de afuera: con un borrador nuevo se vuelve a montar.
  const [draftVersion, setDraftVersion] = useState(0);
  const form = useForm<UpdatePropertyDescriptionInput>({
    resolver: contractResolver(UpdatePropertyDescriptionInputSchema),
    defaultValues: {
      propertyId: detail.id,
      portalTitle: detail.portalTitle,
      description: detail.description,
    },
  });
  const currentDescription = useWatch({ control: form.control, name: 'description' }) ?? '';
  return (
    <Form {...form}>
      <form
        className="flex flex-col gap-4"
        onSubmit={submitWith(form, (values) => {
          const short = descriptionRequired && !descriptionIsEnough(values.description ?? '');
          required.guard(short ? ['description'] : [], () => {
            controls.save(() => updatePropertyDescriptionAction(values), 'Descripción guardada.');
          });
        })}
      >
        <TextField
          control={form.control}
          name="portalTitle"
          label="Título para portales"
          maxLength={120}
          description="Vacío: se sugiere a partir del tipo, la operación y el barrio."
        />
        {aiDescription && (
          <div className="-mb-2 flex justify-end">
            <AiDescriptionButton
              propertyId={detail.id}
              replaces={currentDescription !== ''}
              onDraft={(html) => {
                form.setValue('description', html, { shouldDirty: true });
                setDraftVersion((version) => version + 1);
              }}
            />
          </div>
        )}
        <RichTextField
          key={draftVersion}
          control={form.control}
          name="description"
          label={<RequiredLabel required={descriptionRequired}>Descripción</RequiredLabel>}
          ariaLabel="Descripción"
          description={`Hasta ${MAX_DESCRIPTION_LENGTH.toLocaleString('es-AR')} caracteres, con el formato.`}
        />
        <InlineFormActions controls={controls} />
        {required.dialog}
      </form>
    </Form>
  );
}
