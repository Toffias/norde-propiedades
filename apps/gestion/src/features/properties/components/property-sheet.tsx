'use client';

import {
  CreatePropertyInputSchema,
  CURRENCIES,
  OPERATIONS,
  type CreatePropertyInput,
  type CreatePropertyValues,
  type GeocodingOutcome,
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
import { Loader2Icon } from 'lucide-react';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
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
import { createPropertyAction, loadLocationOptions } from '../actions';
import { CURRENCY_LABELS, OPERATION_LABELS, PROPERTY_TYPE_LABELS } from '../labels';
import { useIdempotencyKey } from '../../shared/hooks/use-idempotency-key';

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
  title,
  description,
  children,
}: {
  readonly title: string;
  readonly description: string;
  readonly children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-4 border-b border-border pb-5 last:border-b-0 last:pb-0">
      <div>
        <h3 className="text-sm font-semibold">{title}</h3>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      {children}
    </section>
  );
}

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
}: {
  readonly navigation: PanelNavigation;
  readonly enabledTypes: readonly PropertyType[];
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
      {panel?.kind === 'new' && <NewPropertyForm onDone={close} enabledTypes={enabledTypes} />}
    </EntitySheet>
  );
}

function NewPropertyForm({
  onDone,
  enabledTypes,
}: {
  readonly onDone: () => void;
  readonly enabledTypes: readonly PropertyType[];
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

  async function submit(values: CreatePropertyValues) {
    setError(undefined);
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
    }
  }

  const pending = form.formState.isSubmitting;
  const currency = useWatch({ control: form.control, name: 'currency' });

  function textField(
    name: FieldPath<PropertyValues>,
    label: string,
    options: {
      readonly description?: string;
      readonly optional?: boolean;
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
              {label}
              {options.optional === true && ' (opcional)'}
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
        onSubmit={(event) => void form.handleSubmit(submit)(event)}
      >
        <SheetBody scroll className="flex flex-col gap-5">
          <FormAlert message={error} />

          <Section title="Propiedad" description="El código de referencia se asigna al guardar.">
            <div className="grid gap-4 sm:grid-cols-2 ">
              {selectField('propertyType', 'Tipo', enabledTypes, PROPERTY_TYPE_LABELS)}
              {selectField('operation', 'Operación', OPERATIONS, OPERATION_LABELS)}
              {selectField('currency', 'Moneda', CURRENCIES, CURRENCY_LABELS)}
              <AmountField
                control={form.control}
                name="price"
                label="Precio (opcional)"
                prefix={CURRENCY_SYMBOL[currency]}
                description="Lo podés cargar después."
              />
            </div>
          </Section>

          <Section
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
          </Section>

          <Section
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
                    <FormLabel>Barrio, localidad o provincia</FormLabel>
                    <FormControl>
                      <EntityPicker
                        value={field.value}
                        initial={undefined}
                        onChange={field.onChange}
                        loadPage={loadLocationOptions}
                        placeholder="Buscar ubicación"
                        searchPlaceholder="Ej. Palermo"
                      />
                    </FormControl>
                    <FormDescription>
                      Barrio, localidad y provincia salen de la ubicación elegida.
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
            title="Para publicar"
            description="Lo que ven la web y los portales. Si lo dejás vacío, se arma solo."
          >
            <div className="grid gap-4 sm:grid-cols-2">
              {textField('publishAddress', 'Dirección para publicar', {
                optional: true,
                description:
                  'Vacío: la calle con la altura redondeada, por ejemplo "Gurruchaga al 1800".',
              })}
              {textField('portalTitle', 'Título para portales', {
                optional: true,
                description:
                  'Vacío: tipo, operación y barrio, por ejemplo "Departamento en venta en Palermo".',
              })}
              {textField('latitude', 'Latitud', {
                optional: true,
                inputMode: 'decimal',
                description: 'Para el mapa. Vacía: se busca con la dirección.',
              })}
              {textField('longitude', 'Longitud', {
                optional: true,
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
    </Form>
  );
}
