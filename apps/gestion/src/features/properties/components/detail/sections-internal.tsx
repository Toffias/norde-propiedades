'use client';

import type { SourceAppraisal } from '@norde/core/appraisals/contracts';
import {
  ChangePropertyCodeInputSchema,
  UpdatePropertyInternalInfoInputSchema,
  type ChangePropertyCodeInput,
  type PanelPropertyDetail,
  type PanelUserRef,
  type UpdatePropertyInternalInfoInput,
} from '@norde/core/properties/contracts';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@norde/ui/components/form';
import { Label } from '@norde/ui/components/label';
import { PagedMultiSelect, type LoadComboboxPage } from '@norde/ui/components/paged-combobox';
import { Button } from '@norde/ui/components/button';
import { Loader2Icon, LockIcon, XIcon } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { Fragment, useState, type SyntheticEvent } from 'react';
import { useForm } from 'react-hook-form';

import { EMPTY_VALUE, formatDateTime } from '../../../../lib/format';
import { contractResolver } from '../../../../lib/form';
import { formatAppraisalRange } from '../../../appraisals/format';
import { APPRAISAL_STATUS_DISPLAY } from '../../../appraisals/labels';
import { appraisalHref } from '../../../appraisals/paths';
import { loadClientOptions } from '../../../clients/actions';
import { CREATE_CLIENT_OPTION } from '../../../clients/components/client-quick-create-dialog';
import { loadUserOptions } from '../../../identity/actions';
import { EntityPicker } from '../../../identity/components/entity-picker';
import {
  addPropertyOwnerAction,
  changePropertyCodeAction,
  changePropertyProducerAction,
  removePropertyOwnerAction,
  updatePropertyInternalInfoAction,
} from '../../detail-actions';
import { TextareaField, TextField, submitWith } from '../../../shared/components/form-fields';
import {
  Facts,
  InlineFormActions,
  InlineSection,
  type InlineFormControls,
} from '../../../shared/components/inline-section';

/** Contactos activos que el actor ve, por nombre, teléfono o email. */
const loadOwners: LoadComboboxPage = (search, page) => loadClientOptions(search, page);

function name(user: PanelUserRef | undefined): string {
  if (user === undefined) return EMPTY_VALUE;
  // Un job (la conversión de una tasación, una importación): como en el historial.
  if (user.id.startsWith('system:')) return 'El sistema';
  return user.name ?? 'Usuario inactivo';
}

function text(value: string | undefined): string {
  return value === undefined || value === '' ? EMPTY_VALUE : value;
}

/** "TAS0001 · Ingresada · Venta: US$ 110.000 a US$ 120.000", con link a la ficha de la tasación. */
function SourceAppraisalFact({ appraisal }: { readonly appraisal: SourceAppraisal }) {
  const parts = [
    APPRAISAL_STATUS_DISPLAY[appraisal.status].label,
    appraisal.sale && `Venta: ${formatAppraisalRange(appraisal.sale)}`,
    appraisal.rent && `Alquiler: ${formatAppraisalRange(appraisal.rent)}`,
    appraisal.deletedAt !== undefined && 'En la papelera',
  ].filter((part) => typeof part === 'string');
  return (
    <span>
      <Link
        // La ficha de la tasación: typedRoutes no verifica un segmento armado.
        href={appraisalHref(appraisal.id) as Route}
        className="font-semibold text-primary underline-offset-2 hover:underline"
      >
        {appraisal.code}
      </Link>
      <span className="font-normal text-muted-foreground"> · {parts.join(' · ')}</span>
    </span>
  );
}

/** Información interna: no sale en la web ni en los portales. */
export function InternalSection({
  detail,
  sourceAppraisal,
  canEdit,
  canChangeProducer,
  showExtras,
}: {
  readonly detail: PanelPropertyDetail;
  /** La tasación que se convirtió en esta propiedad, si el usuario la puede ver. */
  readonly sourceAppraisal: SourceAppraisal | undefined;
  readonly canEdit: boolean;
  readonly canChangeProducer: boolean;
  /** Tasadores, mantenimiento y llaves: ocultos mientras Norde no los use (#268). */
  readonly showExtras: boolean;
}) {
  const { internal } = detail;
  return (
    <InlineSection
      title="Información interna"
      icon={LockIcon}
      canEdit={canEdit}
      view={
        <div className="flex flex-col gap-4">
          <Facts
            items={[
              { label: 'Código de referencia', value: detail.code },
              { label: 'Captador (productor)', value: name(detail.producer) },
              ...(showExtras
                ? [
                    {
                      label: 'Tasadores',
                      value:
                        internal.appraisers.length === 0
                          ? EMPTY_VALUE
                          : internal.appraisers.map((user) => name(user)).join(', '),
                    },
                  ]
                : []),
              ...(sourceAppraisal === undefined
                ? []
                : [
                    {
                      label: 'Tasación de origen',
                      value: <SourceAppraisalFact appraisal={sourceAppraisal} />,
                    },
                  ]),
              ...(showExtras
                ? [
                    { label: 'Mantenimiento', value: name(internal.maintenance) },
                    { label: 'Ubicación de las llaves', value: text(internal.keysLocation) },
                  ]
                : []),
              { label: 'Propietarios', value: <OwnerLinks owners={detail.owners} /> },
              {
                label: 'Creada por',
                value: `${name(detail.createdBy)} · ${formatDateTime(detail.createdAt)}`,
              },
            ]}
          />
          <Facts
            items={[
              { label: 'Información legal', value: text(internal.legalInfo) },
              { label: 'Comentarios internos', value: text(internal.internalComments) },
            ]}
          />
        </div>
      }
      form={(controls) => (
        <InternalForms
          detail={detail}
          controls={controls}
          canChangeProducer={canChangeProducer}
          showExtras={showExtras}
        />
      )}
    />
  );
}

function InternalForms({
  detail,
  controls,
  canChangeProducer,
  showExtras,
}: {
  readonly detail: PanelPropertyDetail;
  readonly controls: InlineFormControls;
  readonly canChangeProducer: boolean;
  readonly showExtras: boolean;
}) {
  // Los formularios comparten el guardado: esto marca cuál lo disparó, para su spinner.
  const [saving, setSaving] = useState<string | undefined>();
  const keyed = (key: string): KeyedControls => ({
    ...controls,
    save: (action, success) => {
      setSaving(key);
      controls.save(action, success);
    },
    spinning: (target = key) => controls.pending && saving === target,
  });
  return (
    <div className="flex flex-col gap-6">
      <CodeForm detail={detail} controls={keyed('code')} />
      {canChangeProducer && <ProducerForm detail={detail} controls={keyed('producer')} />}
      {canChangeProducer && <OwnersForm detail={detail} controls={controls} keyed={keyed} />}
      <InternalInfoForm detail={detail} controls={controls} showExtras={showExtras} />
    </div>
  );
}

/** Los controles de un formulario de la sección, con su propio spinner. */
interface KeyedControls extends InlineFormControls {
  /** Si el guardado en curso lo disparó este formulario (o la clave indicada). */
  readonly spinning: (key?: string) => boolean;
}

function CodeForm({
  detail,
  controls,
}: {
  readonly detail: PanelPropertyDetail;
  readonly controls: KeyedControls;
}) {
  const form = useForm<ChangePropertyCodeInput>({
    resolver: contractResolver(ChangePropertyCodeInputSchema),
    defaultValues: { propertyId: detail.id, code: detail.code },
  });
  return (
    <Form {...form}>
      <form
        className="flex items-end gap-2"
        onSubmit={submitWith(form, (values) => {
          controls.save(() => changePropertyCodeAction(values), 'Código actualizado.');
        })}
      >
        <div className="flex-1">
          <TextField
            control={form.control}
            name="code"
            label="Código de referencia"
            autoCapitalize="characters"
          />
        </div>
        <button
          type="submit"
          className="mb-0.5 inline-flex h-9 items-center gap-2 rounded-md border border-input px-3 text-sm font-medium hover:bg-muted disabled:opacity-50"
          disabled={controls.pending}
        >
          {controls.spinning() && <Loader2Icon className="h-4 w-4 animate-spin" />}
          Cambiar código
        </button>
      </form>
    </Form>
  );
}

function ProducerForm({
  detail,
  controls,
}: {
  readonly detail: PanelPropertyDetail;
  readonly controls: KeyedControls;
}) {
  const [userId, setUserId] = useState<string | undefined>(detail.producer?.id);
  function submit(event: SyntheticEvent) {
    event.preventDefault();
    if (userId === undefined) return;
    controls.save(
      () => changePropertyProducerAction({ propertyId: detail.id, userId }),
      'Captador actualizado.',
    );
  }
  return (
    <form className="flex items-end gap-2" onSubmit={submit}>
      <div className="flex flex-1 flex-col gap-1.5">
        <Label>Captador (productor)</Label>
        <EntityPicker
          value={userId}
          initial={
            detail.producer === undefined
              ? undefined
              : { value: detail.producer.id, label: name(detail.producer) }
          }
          onChange={setUserId}
          loadPage={loadUserOptions}
          placeholder="Elegí el captador"
          searchPlaceholder="Buscar usuario"
        />
      </div>
      <button
        type="submit"
        className="mb-0.5 inline-flex h-9 items-center gap-2 rounded-md border border-input px-3 text-sm font-medium hover:bg-muted disabled:opacity-50"
        disabled={controls.pending || userId === undefined || userId === detail.producer?.id}
      >
        {controls.spinning() && <Loader2Icon className="h-4 w-4 animate-spin" />}
        Cambiar captador
      </button>
    </form>
  );
}

/** Los propietarios, con el enlace a su ficha de contacto. */
function OwnerLinks({ owners }: { readonly owners: PanelPropertyDetail['owners'] }) {
  if (owners.length === 0) return EMPTY_VALUE;
  return owners.map((owner, index) => (
    <Fragment key={owner.id}>
      {index > 0 && ', '}
      <Link
        // La ficha del contacto: typedRoutes no verifica un segmento armado.
        href={`/contactos/${owner.id}` as Route}
        className="hover:underline"
      >
        {owner.name}
      </Link>
    </Fragment>
  ));
}

/** Suma o quita propietarios, uno por vez: cada cambio queda en el historial. */
function OwnersForm({
  detail,
  controls,
  keyed,
}: {
  readonly detail: PanelPropertyDetail;
  readonly controls: InlineFormControls;
  /** Los controles de cada botón: el de agregar y el de quitar cada propietario. */
  readonly keyed: (key: string) => KeyedControls;
}) {
  const [clientId, setClientId] = useState<string | undefined>();
  const adding = keyed('owner-add');
  const owned = new Set(detail.owners.map((owner) => owner.id));
  function submit(event: SyntheticEvent) {
    event.preventDefault();
    if (clientId === undefined) return;
    adding.save(
      () => addPropertyOwnerAction({ propertyId: detail.id, clientId }),
      'Propietario agregado.',
    );
  }
  return (
    <div className="flex flex-col gap-1.5">
      <Label>Propietarios (privado)</Label>
      {detail.owners.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {detail.owners.map((owner) => (
            <li
              key={owner.id}
              className="flex items-center gap-1 rounded-md border border-input py-0.5 pr-0.5 pl-2 text-sm"
            >
              {owner.name}
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="h-6 w-6"
                aria-label={`Quitar a ${owner.name} como propietario`}
                disabled={controls.pending}
                onClick={() => {
                  keyed(`owner-${owner.id}`).save(
                    () => removePropertyOwnerAction({ propertyId: detail.id, clientId: owner.id }),
                    'Propietario quitado.',
                  );
                }}
              >
                {adding.spinning(`owner-${owner.id}`) ? (
                  <Loader2Icon className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <XIcon className="h-3.5 w-3.5" />
                )}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form className="flex items-end gap-2" onSubmit={submit}>
        <div className="min-w-0 flex-1">
          <EntityPicker
            value={clientId}
            initial={undefined}
            onChange={setClientId}
            loadPage={loadOwners}
            placeholder="Buscar contacto"
            searchPlaceholder="Nombre, teléfono o email"
            create={CREATE_CLIENT_OPTION}
          />
        </div>
        <button
          type="submit"
          className="mb-0.5 inline-flex h-9 items-center gap-2 rounded-md border border-input px-3 text-sm font-medium hover:bg-muted disabled:opacity-50"
          disabled={controls.pending || clientId === undefined || owned.has(clientId)}
        >
          {adding.spinning() && <Loader2Icon className="h-4 w-4 animate-spin" />}
          Agregar propietario
        </button>
      </form>
    </div>
  );
}

function InternalInfoForm({
  detail,
  controls,
  showExtras,
}: {
  readonly detail: PanelPropertyDetail;
  readonly controls: InlineFormControls;
  /** Ocultos, los tasadores, el mantenimiento y las llaves se guardan como estaban. */
  readonly showExtras: boolean;
}) {
  const { internal } = detail;
  const form = useForm<UpdatePropertyInternalInfoInput>({
    resolver: contractResolver(UpdatePropertyInternalInfoInputSchema),
    defaultValues: {
      propertyId: detail.id,
      maintenanceUserId: internal.maintenance?.id,
      appraiserUserIds: internal.appraisers.map((user) => user.id),
      keysLocation: internal.keysLocation ?? '',
      legalInfo: internal.legalInfo ?? '',
      internalComments: internal.internalComments ?? '',
    },
  });
  const [appraisers, setAppraisers] = useState(
    internal.appraisers.map((user) => ({ value: user.id, label: name(user) })),
  );

  return (
    <Form {...form}>
      <form
        className="flex flex-col gap-4"
        onSubmit={submitWith(form, (values) => {
          controls.save(
            () =>
              updatePropertyInternalInfoAction({
                ...values,
                appraiserUserIds: appraisers.map((user) => user.value),
              }),
            'Información interna guardada.',
          );
        })}
      >
        {showExtras && (
          <div className="flex flex-col gap-1.5">
            <Label>Tasadores</Label>
            <PagedMultiSelect
              value={appraisers}
              onChange={(next) => {
                setAppraisers([...next]);
              }}
              loadPage={loadUserOptions}
              placeholder="Elegí los tasadores"
              searchPlaceholder="Buscar usuario"
            />
          </div>
        )}
        {showExtras && (
          <FormField
            control={form.control}
            name="maintenanceUserId"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Usuario de mantenimiento</FormLabel>
                <FormControl>
                  <EntityPicker
                    value={field.value}
                    initial={
                      internal.maintenance === undefined
                        ? undefined
                        : { value: internal.maintenance.id, label: name(internal.maintenance) }
                    }
                    onChange={field.onChange}
                    loadPage={loadUserOptions}
                    placeholder="Sin usuario de mantenimiento"
                    searchPlaceholder="Buscar usuario"
                    clearLabel="Quitar el usuario de mantenimiento"
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        )}
        {showExtras && (
          <TextField control={form.control} name="keysLocation" label="Ubicación de las llaves" />
        )}
        <TextareaField control={form.control} name="legalInfo" label="Información legal" rows={3} />
        <TextareaField
          control={form.control}
          name="internalComments"
          label="Comentarios internos"
          rows={3}
        />
        <InlineFormActions controls={controls} />
      </form>
    </Form>
  );
}
