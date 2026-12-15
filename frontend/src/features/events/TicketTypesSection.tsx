import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { parseApiError } from '../../api/api-errors';
import { AuthBanner } from '../auth/components/AuthBanner';
import {
  createTicketType,
  deleteTicketType,
  updateTicketType,
} from './events.api';
import {
  formatEventDateTime,
  formatPricePkr,
  isoToLocalInputValue,
  localInputValueToIso,
} from './events.formatters';
import {
  type TicketTypeFormValues,
  ticketTypeFormSchema,
} from './events.schemas';
import styles from './OrganizerEvents.module.css';
import type { EventStatus, OrganizationTicketType } from './events.types';

interface TicketTypesSectionProps {
  organizationId: string;
  eventId: string;
  eventCapacity: number;
  eventStatus: EventStatus;
  orgSuspended: boolean;
  ticketTypes: OrganizationTicketType[];
}

function TicketTypeEditRow({
  organizationId,
  eventId,
  tier,
  locked,
  onDone,
  onError,
  onSuccess,
}: {
  organizationId: string;
  eventId: string;
  tier: OrganizationTicketType;
  locked: boolean;
  onDone: () => void;
  onError: (msg: string) => void;
  onSuccess: (msg: string) => void;
}) {
  const queryClient = useQueryClient();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<TicketTypeFormValues>({
    resolver: zodResolver(ticketTypeFormSchema),
    defaultValues: {
      name: tier.name,
      pricePkr: tier.pricePaisa / 100,
      quantity: tier.quantity,
      salesStartAt: isoToLocalInputValue(tier.salesStartAt),
      salesEndAt: isoToLocalInputValue(tier.salesEndAt),
    },
  });

  async function onSave(values: TicketTypeFormValues) {
    onError('');
    try {
      await updateTicketType(organizationId, eventId, tier.id, {
        name: values.name.trim(),
        pricePaisa: Math.round(values.pricePkr * 100),
        quantity: values.quantity,
        salesStartAt: localInputValueToIso(values.salesStartAt),
        salesEndAt: localInputValueToIso(values.salesEndAt),
      });
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ['organizations', organizationId, 'events', eventId],
        }),
        queryClient.invalidateQueries({
          queryKey: ['events', 'public'],
        }),
      ]);
      onSuccess(`Updated ticket type "${values.name.trim()}".`);
      onDone();
    } catch (error) {
      const parsed = parseApiError(error);
      if (parsed.fieldErrors.name?.[0]) {
        setError('name', { type: 'server', message: parsed.fieldErrors.name[0] });
      }
      if (parsed.fieldErrors.quantity?.[0]) {
        setError('quantity', {
          type: 'server',
          message: parsed.fieldErrors.quantity[0],
        });
      }
      if (parsed.fieldErrors.salesEndAt?.[0]) {
        setError('salesEndAt', {
          type: 'server',
          message: parsed.fieldErrors.salesEndAt[0],
        });
      }
      onError(parsed.message);
    }
  }

  return (
    <form
      onSubmit={handleSubmit(onSave)}
      aria-busy={isSubmitting}
      className={styles.ticketTierCard}
      noValidate
    >
      <div className={styles.twoCol}>
        <div className={styles.field}>
          <label
            className={styles.labelText}
            htmlFor={`edit-tt-name-${tier.id}`}
          >
            Tier name
          </label>
          <input
            id={`edit-tt-name-${tier.id}`}
            type="text"
            disabled={locked || isSubmitting}
            aria-invalid={errors.name ? 'true' : undefined}
            aria-describedby={
              errors.name ? `edit-tt-name-${tier.id}-error` : undefined
            }
            className={`${styles.input} ${errors.name ? styles.inputInvalid : ''}`}
            {...register('name')}
          />
          {errors.name ? (
            <span
              id={`edit-tt-name-${tier.id}-error`}
              className={styles.fieldError}
              role="alert"
            >
              {errors.name.message}
            </span>
          ) : null}
        </div>

        <div className={styles.twoCol}>
          <div className={styles.field}>
            <label
              className={styles.labelText}
              htmlFor={`edit-tt-price-${tier.id}`}
            >
              Price (PKR)
            </label>
            <input
              id={`edit-tt-price-${tier.id}`}
              type="number"
              step="0.01"
              min="0.01"
              disabled={locked || isSubmitting}
              aria-invalid={errors.pricePkr ? 'true' : undefined}
              aria-describedby={
                errors.pricePkr ? `edit-tt-price-${tier.id}-error` : undefined
              }
              className={`${styles.input} ${errors.pricePkr ? styles.inputInvalid : ''}`}
              {...register('pricePkr', { valueAsNumber: true })}
            />
            {errors.pricePkr ? (
              <span
                id={`edit-tt-price-${tier.id}-error`}
                className={styles.fieldError}
                role="alert"
              >
                {errors.pricePkr.message}
              </span>
            ) : null}
          </div>

          <div className={styles.field}>
            <label
              className={styles.labelText}
              htmlFor={`edit-tt-qty-${tier.id}`}
            >
              Quantity (sold: {tier.sold})
            </label>
            <input
              id={`edit-tt-qty-${tier.id}`}
              type="number"
              min={Math.max(1, tier.sold)}
              max={5000}
              disabled={locked || isSubmitting}
              aria-invalid={errors.quantity ? 'true' : undefined}
              aria-describedby={
                errors.quantity ? `edit-tt-qty-${tier.id}-error` : undefined
              }
              className={`${styles.input} ${errors.quantity ? styles.inputInvalid : ''}`}
              {...register('quantity', { valueAsNumber: true })}
            />
            {errors.quantity ? (
              <span
                id={`edit-tt-qty-${tier.id}-error`}
                className={styles.fieldError}
                role="alert"
              >
                {errors.quantity.message}
              </span>
            ) : null}
          </div>
        </div>
      </div>

      <div className={styles.twoCol}>
        <div className={styles.field}>
          <label
            className={styles.labelText}
            htmlFor={`edit-tt-start-${tier.id}`}
          >
            Sales start (optional)
          </label>
          <input
            id={`edit-tt-start-${tier.id}`}
            type="datetime-local"
            disabled={locked || isSubmitting}
            className={styles.input}
            {...register('salesStartAt')}
          />
        </div>
        <div className={styles.field}>
          <label
            className={styles.labelText}
            htmlFor={`edit-tt-end-${tier.id}`}
          >
            Sales end (optional)
          </label>
          <input
            id={`edit-tt-end-${tier.id}`}
            type="datetime-local"
            disabled={locked || isSubmitting}
            aria-invalid={errors.salesEndAt ? 'true' : undefined}
            aria-describedby={
              errors.salesEndAt ? `edit-tt-end-${tier.id}-error` : undefined
            }
            className={`${styles.input} ${errors.salesEndAt ? styles.inputInvalid : ''}`}
            {...register('salesEndAt')}
          />
          {errors.salesEndAt ? (
            <span
              id={`edit-tt-end-${tier.id}-error`}
              className={styles.fieldError}
              role="alert"
            >
              {errors.salesEndAt.message}
            </span>
          ) : null}
        </div>
      </div>

      <div className={styles.headerActions}>
        <button
          type="submit"
          disabled={locked || isSubmitting}
          className={styles.smallBtn}
        >
          {isSubmitting ? 'Saving…' : 'Save Tier'}
        </button>
        <button type="button" onClick={onDone} className={styles.smallBtn}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export function TicketTypesSection({
  organizationId,
  eventId,
  eventCapacity,
  eventStatus,
  orgSuspended,
  ticketTypes,
}: TicketTypesSectionProps) {
  const queryClient = useQueryClient();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{
    tone: 'error' | 'success';
    message: string;
  } | null>(null);

  const locked = orgSuspended || eventStatus === 'CANCELLED';
  const totalAllocated = ticketTypes.reduce((sum, t) => sum + t.quantity, 0);
  const remainingCapacity = eventCapacity - totalAllocated;

  const {
    register,
    handleSubmit,
    reset,
    control,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<TicketTypeFormValues>({
    resolver: zodResolver(ticketTypeFormSchema),
    defaultValues: {
      name: '',
      pricePkr: 1000,
      quantity: Math.max(
        1,
        Math.min(50, remainingCapacity > 0 ? remainingCapacity : 1),
      ),
      salesStartAt: '',
      salesEndAt: '',
    },
  });

  const watchedPricePkr = useWatch({ control, name: 'pricePkr' });
  const previewPaisa =
    typeof watchedPricePkr === 'number' && !Number.isNaN(watchedPricePkr)
      ? Math.max(0, Math.round(watchedPricePkr * 100))
      : 0;

  async function onCreate(values: TicketTypeFormValues) {
    setBanner(null);
    try {
      const created = await createTicketType(organizationId, eventId, {
        name: values.name.trim(),
        pricePaisa: Math.round(values.pricePkr * 100),
        quantity: values.quantity,
        salesStartAt: localInputValueToIso(values.salesStartAt),
        salesEndAt: localInputValueToIso(values.salesEndAt),
      });
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ['organizations', organizationId, 'events', eventId],
        }),
        queryClient.invalidateQueries({
          queryKey: ['events', 'public'],
        }),
      ]);
      reset();
      setBanner({
        tone: 'success',
        message: `Added ticket type "${created.name}".`,
      });
    } catch (error) {
      const parsed = parseApiError(error);
      if (parsed.fieldErrors.name?.[0]) {
        setError('name', { type: 'server', message: parsed.fieldErrors.name[0] });
      }
      if (parsed.fieldErrors.quantity?.[0]) {
        setError('quantity', {
          type: 'server',
          message: parsed.fieldErrors.quantity[0],
        });
      }
      if (parsed.fieldErrors.salesEndAt?.[0]) {
        setError('salesEndAt', {
          type: 'server',
          message: parsed.fieldErrors.salesEndAt[0],
        });
      }
      setBanner({ tone: 'error', message: parsed.message });
    }
  }

  async function handleDelete(tier: OrganizationTicketType) {
    setBanner(null);
    setDeletingId(tier.id);
    try {
      await deleteTicketType(organizationId, eventId, tier.id);
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ['organizations', organizationId, 'events', eventId],
        }),
        queryClient.invalidateQueries({
          queryKey: ['events', 'public'],
        }),
      ]);
      if (editingId === tier.id) {
        setEditingId(null);
      }
      setBanner({
        tone: 'success',
        message: `Deleted ticket type "${tier.name}".`,
      });
    } catch (error) {
      setBanner({ tone: 'error', message: parseApiError(error).message });
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className={styles.card}>
      <div className={styles.headerRow}>
        <div>
          <h2 className={styles.sectionTitle}>Ticket Types</h2>
          <p className={styles.helperText}>
            Allocated {totalAllocated} of {eventCapacity} event capacity (
            {remainingCapacity >= 0
              ? `${remainingCapacity} remaining`
              : `${Math.abs(remainingCapacity)} over capacity`}
            ). Price edits apply only to future orders.
          </p>
        </div>
      </div>

      {banner ? (
        <AuthBanner tone={banner.tone} message={banner.message} />
      ) : null}

      {ticketTypes.length === 0 ? (
        <p className={styles.muted}>
          No ticket types added yet. At least one ticket type is required before
          publishing.
        </p>
      ) : (
        <div className={styles.tierList}>
          {ticketTypes.map((tier) =>
            editingId === tier.id ? (
              <TicketTypeEditRow
                key={tier.id}
                organizationId={organizationId}
                eventId={eventId}
                tier={tier}
                locked={locked}
                onDone={() => setEditingId(null)}
                onError={(msg) =>
                  msg
                    ? setBanner({ tone: 'error', message: msg })
                    : setBanner(null)
                }
                onSuccess={(msg) =>
                  setBanner({ tone: 'success', message: msg })
                }
              />
            ) : (
              <div key={tier.id} className={styles.ticketTierCard}>
                <div className={styles.headerRow}>
                  <div>
                    <strong>{tier.name}</strong>
                    <div className={styles.helperText}>
                      {formatPricePkr(tier.pricePaisa)} ·{' '}
                      <span className={styles.mono}>
                        {tier.sold}/{tier.quantity} sold ({tier.available}{' '}
                        available)
                      </span>
                    </div>
                    {tier.salesStartAt || tier.salesEndAt ? (
                      <div className={styles.helperText}>
                        Sales window:{' '}
                        {tier.salesStartAt
                          ? formatEventDateTime(tier.salesStartAt)
                          : 'Immediate'}{' '}
                        –{' '}
                        {tier.salesEndAt
                          ? formatEventDateTime(tier.salesEndAt)
                          : 'Event start'}
                      </div>
                    ) : null}
                  </div>

                  {!locked ? (
                    <div className={styles.headerActions}>
                      <button
                        type="button"
                        className={styles.smallBtn}
                        onClick={() => {
                          setBanner(null);
                          setEditingId(tier.id);
                        }}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className={styles.smallDangerBtn}
                        disabled={
                          deletingId === tier.id ||
                          tier.sold > 0 ||
                          (eventStatus === 'PUBLISHED' &&
                            ticketTypes.length <= 1)
                        }
                        title={
                          tier.sold > 0
                            ? 'Cannot delete a ticket type with sold tickets'
                            : eventStatus === 'PUBLISHED' &&
                                ticketTypes.length <= 1
                              ? 'Published events must keep at least one ticket type'
                              : undefined
                        }
                        onClick={() => void handleDelete(tier)}
                      >
                        {deletingId === tier.id ? 'Deleting…' : 'Delete'}
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>
            ),
          )}
        </div>
      )}

      {!locked ? (
        <form
          onSubmit={handleSubmit(onCreate)}
          aria-busy={isSubmitting}
          className={`${styles.form} ${styles.tierCreate}`}
          noValidate
        >
          <h3 className={styles.sectionTitle}>Add Ticket Type</h3>

          <div className={styles.twoCol}>
            <div className={styles.field}>
              <label htmlFor="new-tt-name" className={styles.labelText}>
                Name <span className={styles.requiredMark}>*</span>
              </label>
              <input
                id="new-tt-name"
                type="text"
                placeholder="e.g. General Admission"
                disabled={isSubmitting}
                aria-invalid={errors.name ? 'true' : undefined}
                aria-describedby={errors.name ? 'new-tt-name-error' : undefined}
                className={`${styles.input} ${errors.name ? styles.inputInvalid : ''}`}
                {...register('name')}
              />
              {errors.name ? (
                <span
                  id="new-tt-name-error"
                  className={styles.fieldError}
                  role="alert"
                >
                  {errors.name.message}
                </span>
              ) : null}
            </div>

            <div className={styles.twoCol}>
              <div className={styles.field}>
                <label htmlFor="new-tt-price" className={styles.labelText}>
                  Price (PKR) <span className={styles.requiredMark}>*</span>
                </label>
                <input
                  id="new-tt-price"
                  type="number"
                  step="0.01"
                  min="0.01"
                  disabled={isSubmitting}
                  aria-invalid={errors.pricePkr ? 'true' : undefined}
                  aria-describedby={
                    errors.pricePkr ? 'new-tt-price-error' : undefined
                  }
                  className={`${styles.input} ${errors.pricePkr ? styles.inputInvalid : ''}`}
                  {...register('pricePkr', { valueAsNumber: true })}
                />
                <span className={styles.helperText}>
                  Stored as {previewPaisa.toLocaleString('en-PK')} paisa
                </span>
                {errors.pricePkr ? (
                  <span
                    id="new-tt-price-error"
                    className={styles.fieldError}
                    role="alert"
                  >
                    {errors.pricePkr.message}
                  </span>
                ) : null}
              </div>

              <div className={styles.field}>
                <label htmlFor="new-tt-qty" className={styles.labelText}>
                  Quantity <span className={styles.requiredMark}>*</span>
                </label>
                <input
                  id="new-tt-qty"
                  type="number"
                  min={1}
                  max={5000}
                  disabled={isSubmitting}
                  aria-invalid={errors.quantity ? 'true' : undefined}
                  aria-describedby={
                    errors.quantity ? 'new-tt-qty-error' : undefined
                  }
                  className={`${styles.input} ${errors.quantity ? styles.inputInvalid : ''}`}
                  {...register('quantity', { valueAsNumber: true })}
                />
                {errors.quantity ? (
                  <span
                    id="new-tt-qty-error"
                    className={styles.fieldError}
                    role="alert"
                  >
                    {errors.quantity.message}
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          <div className={styles.twoCol}>
            <div className={styles.field}>
              <label htmlFor="new-tt-start" className={styles.labelText}>
                Sales start (optional)
              </label>
              <input
                id="new-tt-start"
                type="datetime-local"
                disabled={isSubmitting}
                className={styles.input}
                {...register('salesStartAt')}
              />
            </div>

            <div className={styles.field}>
              <label htmlFor="new-tt-end" className={styles.labelText}>
                Sales end (optional)
              </label>
              <input
                id="new-tt-end"
                type="datetime-local"
                disabled={isSubmitting}
                aria-invalid={errors.salesEndAt ? 'true' : undefined}
                aria-describedby={
                  errors.salesEndAt ? 'new-tt-end-error' : undefined
                }
                className={`${styles.input} ${errors.salesEndAt ? styles.inputInvalid : ''}`}
                {...register('salesEndAt')}
              />
              {errors.salesEndAt ? (
                <span
                  id="new-tt-end-error"
                  className={styles.fieldError}
                  role="alert"
                >
                  {errors.salesEndAt.message}
                </span>
              ) : null}
            </div>
          </div>

          <div>
            <button
              type="submit"
              disabled={isSubmitting}
              className={styles.primaryBtn}
            >
              {isSubmitting ? 'Adding tier…' : '+ Add Ticket Type'}
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
