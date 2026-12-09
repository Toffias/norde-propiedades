'use client';

import {
  CreatePropertyInputSchema,
  CURRENCIES,
  OPERATIONS,
  type CreatePropertyInput,
  type CreatePropertyValues,
  type GeocodingOutcome,
  type PortalRequiredFieldValue,
  type PropertyAddressSuggestion,
  type PropertyType,
} from '@norde/core/properties/contracts';
import { Button } from '@norde/ui/components/button';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@norde/ui/components/form';
import { Input } from '@norde/ui/components/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@norde/ui/components/select';
import type { LoadComboboxPage } from '@norde/ui/components/paged-combobox';
import { SheetBody, SheetFooter } from '@norde/ui/components/sheet';
import { toast } from '@norde/ui/components/sonner';
import {
  HouseIcon,
  Loader2Icon,
  MapIcon,
  MapPinCheckIcon,
  MapPinIcon,
  MapPinXIcon,
  MegaphoneIcon,
  UserIcon,
  type LucideIcon,
} from 'lucide-react';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useForm, useWatch, type FieldPath } from 'react-hook-form';

import { UNEXPECTED_ERROR_MESSAGE } from '../../../lib/errors';
import { CURRENCY_SYMBOL } from '../../../lib/format';
import { AmountField } from '../../shared/components/form-fields';
import { contractResolver } from '../../../lib/form';
import { EntitySheet, type PanelNavigation } from '../../shared/components/entity-sheet';
import { FormAlert } from '../../shared/components/form-alert';
import { loadClientOptions } from '../../clients/actions';
import { CREATE_CLIENT_OPTION } from '../../clients/components/client-quick-create-dialog';
import { EntityPicker } from '../../identity/components/entity-picker';
import {
  createPropertyAction,
  loadLocationOptions,
  suggestPropertyAddressAction,
} from '../actions';
import { CURRENCY_LABELS, OPERATION_LABELS, PROPERTY_TYPE_LABELS } from '../labels';
import { useIdempotencyKey } from '../../shared/hooks/use-idempotency-key';
import { RequiredLabel, usePortalRequiredConfirm } from './portal-required';

type PropertyValues = CreatePropertyInput;

/** Contactos activos que el actor ve, por nombre, teléfono o email. */
const loadOwners: LoadComboboxPage = (search, page) => loadClientOptions(search, page);

const INITIAL_VALUES: PropertyValues = {
  propertyType: 'apartment',
  locationId: undefined,
  operation: 'sale',
  currency: 'USD',
  price: '',
  street: '',
  streetNumber: '',
  floor: '',
  unit: '',
  neighborhood: '',
  city: '',
  province: '',
  publishAddress: '',
  portalTitle: '',
  latitude: '',
  longitude: '',
  ownerClientId: undefined,
};

function Section({
  icon: Icon,
  title,
  description,
  children,
}: {
  readonly icon: LucideIcon;
  readonly title: string;
  readonly description: string;
  readonly children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-4 border-b border-border pb-5 last:border-b-0 last:pb-0">
      <div>
        <h3 className="flex items-center gap-2 text-base font-semibold text-foreground">
          <Icon aria-hidden className="size-4.5 shrink-0" />
          {title}
        </h3>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      {children}
    </section>
  );
}

/** Cuánto se espera después de la última tecla para buscar la dirección en el mapa. */
const SUGGEST_DELAY_MS = 800;

/** Qué se muestra debajo de la dirección según lo que encontró el mapa. */
type SuggestState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'searching' }
  | { readonly kind: 'done'; readonly suggestion: PropertyAddressSuggestion };

/** Qué se avisa al crear, según cómo quedaron las coordenadas para el mapa. */
const GEOCODING_NOTICE: Readonly<Record<GeocodingOutcome, string | undefined>> = {
  manual: undefined,
  found: 'La ubicamos en el mapa a partir de la dirección.',
  not_found: 'No encontramos la dirección en el mapa: cargá las coordenadas en la ficha.',
  failed: 'No pudimos ubicarla en el mapa ahora: cargá las coordenadas en la ficha.',
};

/**
 * Alta corta de una propiedad en el panel lateral del buscador (`?panel=new`): tipo, operación,
 * dirección y ubicación. Queda como borrador y se abre su ficha para completar el resto.
 */
export function PropertySheet({
  navigation,
  enabledTypes,
  portalRequired,
}: {
  readonly navigation: PanelNavigation;
  readonly enabledTypes: readonly PropertyType[];
  readonly portalRequired: Readonly<Record<PropertyType, readonly PortalRequiredFieldValue[]>>;
}) {
  const { panel, close } = navigation;
  return (
    <EntitySheet
      open={panel?.kind === 'new'}
      onClose={close}
      width="wide"
      title="Nueva propiedad"
      description="Lo indispensable para tenerla en la cartera. El resto se completa en la ficha."
    >
      {panel?.kind === 'new' && (
        <NewPropertyForm
          onDone={close}
          enabledTypes={enabledTypes}
          portalRequired={portalRequired}
        />
      )}
    </EntitySheet>
  );
}

function NewPropertyForm({
  onDone,
  enabledTypes,
  portalRequired,
}: {
  readonly onDone: () => void;
  readonly enabledTypes: readonly PropertyType[];
  readonly portalRequired: Readonly<Record<PropertyType, readonly PortalRequiredFieldValue[]>>;
}) {
  const [error, setError] = useState<string | undefined>();
  // Por buscador (catálogo de ubicaciones) o a mano, como en Tokko.
  const [manualPlace, setManualPlace] = useState(false);
  const idempotency = useIdempotencyKey();
  const router = useRouter();
  const form = useForm<PropertyValues, unknown, CreatePropertyValues>({
    resolver: contractResolver(CreatePropertyInputSchema),
    defaultValues: { ...INITIAL_VALUES, propertyType: enabledTypes[0] ?? 'apartment' },
  });

  const required = usePortalRequiredConfirm();
  const [submitting, setSubmitting] = useState(false);

  /** Lo exigido por los portales que quedó vacío en el alta (precio y coordenadas). */
  function missingForPortals(values: CreatePropertyValues): PortalRequiredFieldValue[] {
    const wanted = new Set(portalRequired[values.propertyType]);
    return [
      ...(wanted.has('price') && values.price === undefined ? (['price'] as const) : []),
      ...(wanted.has('coordinates') && values.latitude === undefined
        ? (['coordinates'] as const)
        : []),
    ];
  }

  async function submit(values: CreatePropertyValues) {
    if (submitting) return;
    setError(undefined);
    setSubmitting(true);
    try {
      const result = await createPropertyAction({ ...values, idempotencyKey: idempotency.key });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      idempotency.renew();
      const notice =
        result.geocoding === undefined ? undefined : GEOCODING_NOTICE[result.geocoding];
      toast.success(`Propiedad ${result.code ?? ''} creada como borrador`, {
        description: notice ?? 'Completá la ficha para publicarla.',
      });
      // El alta es corta: se sigue en la ficha del borrador para completarla.
      if (result.propertyId === undefined) onDone();
      else router.push(`/propiedades/${result.propertyId}` as Route);
    } catch {
      setError(UNEXPECTED_ERROR_MESSAGE);
    } finally {
      setSubmitting(false);
    }
  }

  // El guardado puede esperar la confirmación del aviso de portales: se sigue aparte del formulario.
  const pending = submitting;
  const currency = useWatch({ control: form.control, name: 'currency' });
  const propertyType = useWatch({ control: form.control, name: 'propertyType' });
  const isRequired = (field: PortalRequiredFieldValue) =>
    portalRequired[propertyType].includes(field);
  const street = useWatch({ control: form.control, name: 'street' });
  const streetNumber = useWatch({ control: form.control, name: 'streetNumber' });
  const [suggest, setSuggest] = useState<SuggestState>({ kind: 'idle' });
  // La ubicación que sugirió el mapa, para mostrarla elegida en el buscador.
  const [suggestedLocation, setSuggestedLocation] = useState<
    { readonly value: string; readonly label: string; readonly hint?: string } | undefined
  >();
  const lastLookup = useRef('');

  function untouched(name: FieldPath<PropertyValues>): boolean {
    return !form.getFieldState(name).isDirty;
  }

  function applySuggestion(suggestion: PropertyAddressSuggestion) {
    if (untouched('publishAddress')) form.setValue('publishAddress', suggestion.publishAddress);
    const { coordinates } = suggestion;
    if (coordinates !== undefined && untouched('latitude') && untouched('longitude')) {
      form.setValue('latitude', String(coordinates.latitude));
      form.setValue('longitude', String(coordinates.longitude));
      form.clearErrors(['latitude', 'longitude']);
    }
    if (suggestion.outcome !== 'found' || !untouched('locationId')) return;
    // La ubicación ya cargada a mano no se pisa.
    const typed = (['neighborhood', 'city', 'province'] as const).some((f) => !untouched(f));
    if (manualPlace && typed) return;
    const { location, place } = suggestion;
    if (location !== undefined) {
      setManualPlace(false);
      setSuggestedLocation({
        value: location.id,
        label: location.name,
        ...(location.place === '' ? {} : { hint: location.place }),
      });
      form.setValue('locationId', location.id);
      form.clearErrors(['locationId', 'neighborhood', 'city', 'province']);
      return;
    }
    // No está en el catálogo: se pasa a carga manual con lo que informó el mapa.
    if (place.city === '' && place.province === '') return;
    setManualPlace(true);
    form.setValue('locationId', undefined);
    for (const field of ['neighborhood', 'city', 'province'] as const) {
      if (untouched(field) && place[field] !== '') form.setValue(field, place[field]);
    }
  }

  // Al dejar de escribir la calle y la altura: dirección para publicar, coordenadas y ubicación.
  // Solo se completa lo que el usuario no tocó (los campos que no están "dirty").
  // La búsqueda la disparan solo la calle y la altura; la última versión de applySuggestion (que
  // lee el estado del formulario) se guarda aparte para usarla al llegar la respuesta.
  const applyRef = useRef(applySuggestion);
  useEffect(() => {
    applyRef.current = applySuggestion;
  });
  useEffect(() => {
    const text = street.trim();
    const number = (streetNumber ?? '').trim();
    const lookup = `${text}|${number}`;
    if (text.length < 3 || lookup === lastLookup.current) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      lastLookup.current = lookup;
      setSuggest({ kind: 'searching' });
      suggestPropertyAddressAction({
        street: text,
        ...(number === '' ? {} : { streetNumber: number }),
      })
        .then((result) => {
          if (cancelled) return;
          if (!result.ok || result.suggestion === undefined) {
            setSuggest({ kind: 'idle' });
            return;
          }
          applyRef.current(result.suggestion);
          setSuggest({ kind: 'done', suggestion: result.suggestion });
        })
        .catch(() => {
          // Es una ayuda: si falla, se cargan los datos a mano como antes.
          if (!cancelled) setSuggest({ kind: 'idle' });
        });
    }, SUGGEST_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [street, streetNumber]);

  function textField(
    name: FieldPath<PropertyValues>,
    label: string,
    options: {
      readonly description?: string;
      readonly optional?: boolean;
      /** Lo exige algún portal: "(obligatorio)" en rojo, aunque el alta lo deje vacío. */
      readonly required?: boolean;
      readonly className?: string;
      readonly inputMode?: 'decimal';
    } = {},
  ) {
    return (
      <FormField
        control={form.control}
        name={name}
        render={({ field }) => (
          <FormItem className={options.className}>
            <FormLabel>
              <RequiredLabel required={options.required === true}>
                {label}
                {options.optional === true && ' (opcional)'}
              </RequiredLabel>
            </FormLabel>
            <FormControl>
              <Input
                autoComplete="off"
                {...(options.inputMode ? { inputMode: options.inputMode } : {})}
                name={field.name}
                ref={field.ref}
                onBlur={field.onBlur}
                onChange={field.onChange}
                value={typeof field.value === 'string' ? field.value : ''}
              />
            </FormControl>
            {options.description !== undefined && (
              <FormDescription>{options.description}</FormDescription>
            )}
            <FormMessage />
          </FormItem>
        )}
      />
    );
  }

  function selectField<T extends string>(
    name: 'propertyType' | 'operation' | 'currency',
    label: string,
    values: readonly T[],
    labels: Readonly<Record<T, string>>,
  ) {
    return (
      <FormField
        control={form.control}
        name={name}
        render={({ field }) => (
          <FormItem>
            <FormLabel>{label}</FormLabel>
            <Select value={field.value} onValueChange={field.onChange}>
              <FormControl>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
              </FormControl>
              <SelectContent>
                {values.map((value) => (
                  <SelectItem key={value} value={value}>
                    {labels[value]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FormMessage />
          </FormItem>
        )}
      />
    );
  }

  return (
    <Form {...form}>
      <form
        className="flex min-h-0 flex-1 flex-col"
        noValidate
        onSubmit={(event) =>
          void form.handleSubmit((values) => {
            required.guard(missingForPortals(values), () => {
              void submit(values);
            });
          })(event)
        }
      >
        <SheetBody scroll className="flex flex-col gap-5">
          <FormAlert message={error} />

          <Section
            icon={HouseIcon}
            title="Propiedad"
            description="El código de referencia se asigna al guardar."
          >
            <div className="grid gap-4 sm:grid-cols-2 ">
              {selectField('propertyType', 'Tipo', enabledTypes, PROPERTY_TYPE_LABELS)}
              {selectField('operation', 'Operación', OPERATIONS, OPERATION_LABELS)}
              {selectField('currency', 'Moneda', CURRENCIES, CURRENCY_LABELS)}
              <AmountField
                control={form.control}
                name="price"
                label={<RequiredLabel required={isRequired('price')}>Precio</RequiredLabel>}
                prefix={CURRENCY_SYMBOL[currency]}
                description="Lo podés cargar después."
              />
            </div>
          </Section>

          <Section
            icon={MapPinIcon}
            title="Dirección"
            description="La calle, la altura, el piso y la unidad son privados: no se publican."
          >
            <div className="grid gap-4 sm:grid-cols-2 ">
              {textField('street', 'Calle', { className: 'sm:col-span-2' })}
              {textField('streetNumber', 'Altura', { optional: true })}
              <div className="grid grid-cols-2 gap-4">
                {textField('floor', 'Piso', { optional: true })}
                {textField('unit', 'Unidad', { optional: true })}
              </div>
            </div>
            <AddressLookupStatus state={suggest} />
          </Section>

          <Section
            icon={UserIcon}
            title="Propietario"
            description="Es privado: no se publica. Si son varios, sumá el resto desde la ficha."
          >
            <FormField
              control={form.control}
              name="ownerClientId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Propietario (opcional)</FormLabel>
                  <FormControl>
                    <EntityPicker
                      value={field.value}
                      initial={undefined}
                      onChange={field.onChange}
                      loadPage={loadOwners}
                      placeholder="Buscar contacto"
                      searchPlaceholder="Nombre, teléfono o email"
                      clearLabel="Quitar el propietario"
                      create={CREATE_CLIENT_OPTION}
                    />
                  </FormControl>
                  <FormDescription>
                    Buscalo en contactos. Si no está, crealo desde la misma lista.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          </Section>

          <Section
            icon={MapIcon}
            title="Ubicación"
            description="Buscala en el catálogo; si no está, cargala a mano o pedí que la sumen en Mi empresa."
          >
            {manualPlace ? (
              <div className="grid gap-4 sm:grid-cols-2">
                {textField('neighborhood', 'Barrio')}
                {textField('city', 'Localidad')}
                {textField('province', 'Provincia')}
              </div>
            ) : (
              <FormField
                control={form.control}
                name="locationId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      <RequiredLabel required={isRequired('location')}>
                        Barrio, localidad o provincia
                      </RequiredLabel>
                    </FormLabel>
                    <FormControl>
                      <EntityPicker
                        // Se vuelve a montar cuando el mapa sugiere otra ubicación, para mostrarla.
                        key={suggestedLocation?.value ?? 'none'}
                        value={field.value}
                        initial={suggestedLocation}
                        onChange={(value) => {
                          // Elegida a mano: el mapa ya no la reemplaza.
                          form.setValue('locationId', value, { shouldDirty: true });
                        }}
                        loadPage={loadLocationOptions}
                        placeholder="Buscar ubicación"
                        searchPlaceholder="Ej. Palermo"
                      />
                    </FormControl>
                    <FormDescription>
                      Barrio, localidad, provincia y país salen de la ubicación elegida. Se completa
                      sola con la dirección, si está en el catálogo.
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}
            <Button
              type="button"
              variant="link"
              size="sm"
              className="h-auto self-start p-0"
              onClick={() => {
                if (manualPlace) {
                  form.setValue('neighborhood', '');
                  form.setValue('city', '');
                  form.setValue('province', '');
                } else {
                  form.setValue('locationId', undefined);
                }
                setManualPlace(!manualPlace);
              }}
            >
              {manualPlace ? 'Buscar en el catálogo de ubicaciones' : 'Cargar la ubicación a mano'}
            </Button>
          </Section>

          <Section
            icon={MegaphoneIcon}
            title="Para publicar"
            description="Lo que ven la web y los portales. Si lo dejás vacío, se arma solo."
          >
            <div className="grid gap-4 sm:grid-cols-2">
              {textField('publishAddress', 'Dirección para publicar', {
                optional: true,
                description:
                  'Se completa sola con la altura redondeada, por ejemplo "Miralla al 800".',
              })}
              {textField('portalTitle', 'Título para portales', {
                optional: true,
                description:
                  'Vacío: tipo, operación y barrio, por ejemplo "Departamento en venta en Palermo".',
              })}
              {textField('latitude', 'Latitud', {
                required: isRequired('coordinates'),
                inputMode: 'decimal',
                description: 'Para el mapa. Se completa sola con la dirección.',
              })}
              {textField('longitude', 'Longitud', {
                required: isRequired('coordinates'),
                inputMode: 'decimal',
                description: 'Por ejemplo -58.4321.',
              })}
            </div>
          </Section>
        </SheetBody>
        <SheetFooter>
          <Button type="button" variant="outline" onClick={onDone}>
            Cancelar
          </Button>
          <Button type="submit" disabled={pending}>
            {pending && <Loader2Icon className="h-4 w-4 animate-spin" />}
            Crear propiedad
          </Button>
        </SheetFooter>
      </form>
      {required.dialog}
    </Form>
  );
}

/** Debajo de la dirección: si se está buscando en el mapa y qué se completó. */
function AddressLookupStatus({ state }: { readonly state: SuggestState }) {
  if (state.kind === 'idle') return null;
  if (state.kind === 'searching') {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
        <Loader2Icon className="h-4 w-4 animate-spin" />
        Buscando la dirección en el mapa…
      </p>
    );
  }
  const { suggestion } = state;
  if (suggestion.outcome !== 'found') {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
        <MapPinXIcon className="h-4 w-4 shrink-0" />
        {suggestion.outcome === 'failed'
          ? 'No pudimos buscarla en el mapa ahora: cargá la ubicación y las coordenadas a mano.'
          : 'No la encontramos en el mapa: revisá la calle y la altura, o cargá la ubicación a mano.'}
      </p>
    );
  }
  const where = [
    suggestion.place.neighborhood,
    suggestion.place.city,
    suggestion.place.province,
    suggestion.place.country,
  ]
    .filter((part, index, all) => part !== '' && all.indexOf(part) === index)
    .join(', ');
  return (
    <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
      <MapPinCheckIcon className="h-4 w-4 shrink-0 text-primary" />
      <span>
        La ubicamos en el mapa{where === '' ? '' : ` (${where})`}: completamos la ubicación, las
        coordenadas y la dirección para publicar.
      </span>
    </p>
  );
}
