import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { parseApiError } from '../../api/api-errors';
import { AuthBanner } from '../auth/components/AuthBanner';
import { fetchPublicEventDetails } from '../events/events.api';
import {
  formatEventDateRange,
  formatEventDateTime,
  formatPricePkr,
} from '../events/events.formatters';
import type { PublicTicketType } from '../events/events.types';
import { createCheckoutOrder } from '../orders/orders.api';
import styles from '../orders/Orders.module.css';
import type { CheckoutOrder } from '../orders/orders.types';

function isTierOpenForSale(tier: PublicTicketType, nowMs: number): boolean {
  if (tier.available <= 0) return false;
  if (tier.salesStartAt && new Date(tier.salesStartAt).getTime() > nowMs) {
    return false;
  }
  if (tier.salesEndAt && new Date(tier.salesEndAt).getTime() <= nowMs) {
    return false;
  }
  return true;
}

function formatExpiryCountdown(expiresAtIso: string, nowMs: number): string {
  const diffSec = Math.max(
    0,
    Math.floor((new Date(expiresAtIso).getTime() - nowMs) / 1000),
  );
  if (diffSec === 0) return 'Expired';
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return `${mins}m ${String(secs).padStart(2, '0')}s remaining`;
}

export function CheckoutPage() {
  const { eventId = '' } = useParams();
  const [searchParams] = useSearchParams();
  const requestedTierId = searchParams.get('ticketTypeId') ?? '';
  const queryClient = useQueryClient();

  const [renderedAt] = useState(() => Date.now());
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [selectedTierId, setSelectedTierId] = useState(requestedTierId);
  const [quantity, setQuantity] = useState(1);
  const [attendeeNames, setAttendeeNames] = useState<string[]>(['']);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<{
    message: string;
    blockingOrderId?: string;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmedOrder, setConfirmedOrder] = useState<CheckoutOrder | null>(
    null,
  );

  const eventQuery = useQuery({
    queryKey: ['events', 'public', 'detail', eventId],
    queryFn: () => fetchPublicEventDetails(eventId),
    enabled: Boolean(eventId),
    retry: false,
  });

  useEffect(() => {
    if (!confirmedOrder) return;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [confirmedOrder]);

  const event = eventQuery.data;
  const ticketTypes = event?.ticketTypes ?? [];
  const activeTier =
    ticketTypes.find((t) => t.id === selectedTierId) ??
    ticketTypes.find((t) => t.id === requestedTierId) ??
    ticketTypes.find((t) => isTierOpenForSale(t, renderedAt)) ??
    ticketTypes[0] ??
    null;

  function handleSelectTier(tier: PublicTicketType) {
    setSelectedTierId(tier.id);
    setSubmitError(null);
    const maxForTier = Math.min(10, Math.max(1, tier.available));
    if (quantity > maxForTier) {
      handleQuantityChange(maxForTier);
    }
  }

  function handleQuantityChange(nextQty: number) {
    const clamped = Math.min(10, Math.max(1, nextQty));
    setQuantity(clamped);
    setAttendeeNames((prev) => {
      if (prev.length === clamped) return prev;
      if (prev.length > clamped) return prev.slice(0, clamped);
      return [...prev, ...Array<string>(clamped - prev.length).fill('')];
    });
    setFieldErrors({});
  }

  function handleAttendeeChange(index: number, value: string) {
    setAttendeeNames((prev) =>
      prev.map((item, i) => (i === index ? value : item)),
    );
    setFieldErrors((prev) => {
      if (!prev[`attendee_${index}`]) return prev;
      const copy = { ...prev };
      delete copy[`attendee_${index}`];
      return copy;
    });
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!activeTier || submitting) return;

    setSubmitError(null);
    const errors: Record<string, string> = {};
    const trimmed = attendeeNames.slice(0, quantity).map((n) => n.trim());

    trimmed.forEach((name, idx) => {
      if (name.length < 2 || name.length > 100) {
        errors[`attendee_${idx}`] =
          'Attendee name must be between 2 and 100 characters.';
      }
    });

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setSubmitting(true);
    try {
      const order = await createCheckoutOrder({
        eventId,
        ticketTypeId: activeTier.id,
        quantity,
        attendees: trimmed.map((name) => ({ name })),
      });
      setNowMs(Date.now());
      setConfirmedOrder(order);
      await queryClient.invalidateQueries({ queryKey: ['orders', 'mine'] });
    } catch (error) {
      const parsed = parseApiError(error);
      const blockingOrderId =
        parsed.code === 'PAYMENT_STILL_PENDING' &&
        typeof parsed.details?.orderId === 'string'
          ? parsed.details.orderId
          : undefined;
      setSubmitError({
        message: parsed.message,
        blockingOrderId,
      });
    } finally {
      setSubmitting(false);
    }
  }

  if (eventQuery.isLoading) {
    return <div className={styles.card}>Loading checkout…</div>;
  }

  if (eventQuery.isError || !event) {
    return (
      <section className={styles.page}>
        <Link to="/events" className={styles.backLink}>
          ← Back to Events
        </Link>
        <AuthBanner
          tone="error"
          title="Event Unavailable"
          message={
            eventQuery.error
              ? parseApiError(eventQuery.error).message
              : 'Event not found.'
          }
        />
      </section>
    );
  }

  if (confirmedOrder) {
    return (
      <section className={styles.page}>
        <Link to={`/events/${event.id}`} className={styles.backLink}>
          ← Back to Event Details
        </Link>

        <div>
          <span className={styles.kicker}>ORDER CONFIRMATION</span>
          <h1 className={styles.title}>{confirmedOrder.event.title}</h1>
          <p className={styles.subtitle}>
            Review your server-calculated order details below.
          </p>
        </div>

        {confirmedOrder.reused ? (
          <AuthBanner
            tone="info"
            title="Existing Pending Order Reused"
            message="You already had an active pending order for this ticket tier. Eventora kept its original quantity, price snapshot, expiry time, and attendee names."
          />
        ) : (
          <AuthBanner
            tone="success"
            title="Order Created"
            message="Your order is reserved for checkout confirmation and expires 15 minutes after creation."
          />
        )}

        <div className={styles.layoutGrid}>
          <div className={styles.card}>
            <div className={styles.headerRow}>
              <div>
                <h2 className={styles.sectionTitle}>Order Summary</h2>
                <p className={styles.mono}>{confirmedOrder.id}</p>
              </div>
              <span className={styles.badgePending}>{confirmedOrder.status}</span>
            </div>

            <dl className={styles.dl}>
              <div className={styles.dlRow}>
                <dt className={styles.muted}>Ticket type</dt>
                <dd>
                  <strong>{confirmedOrder.ticketType.name}</strong>
                </dd>
              </div>
              <div className={styles.dlRow}>
                <dt className={styles.muted}>Quantity</dt>
                <dd className={styles.mono}>{confirmedOrder.quantity}</dd>
              </div>
              <div className={styles.dlRow}>
                <dt className={styles.muted}>Unit price snapshot</dt>
                <dd className={styles.mono}>
                  {formatPricePkr(confirmedOrder.unitPricePaisa)}
                </dd>
              </div>
              <div className={styles.dlRow}>
                <dt className={styles.muted}>Total amount</dt>
                <dd className={styles.priceValue}>
                  {formatPricePkr(confirmedOrder.totalAmountPaisa)}
                </dd>
              </div>
              <div className={styles.dlRow}>
                <dt className={styles.muted}>Expires at</dt>
                <dd className={styles.mono}>
                  {formatEventDateTime(confirmedOrder.expiresAt)} (
                  {formatExpiryCountdown(confirmedOrder.expiresAt, nowMs)})
                </dd>
              </div>
            </dl>

            <div>
              <h3 className={styles.sectionTitle} style={{ fontSize: '1.05rem' }}>
                Attendee Names
              </h3>
              <ul className={styles.attendeeList} style={{ marginTop: '0.6rem' }}>
                {confirmedOrder.attendees.map((attendee) => (
                  <li key={attendee.seqNo} className={styles.attendeeItem}>
                    <span className={styles.mono}>#{attendee.seqNo}</span>
                    <span>{attendee.name}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <aside className={styles.summaryCard}>
            <h2 className={styles.sectionTitle}>Next Steps</h2>
            <p className={styles.muted}>
              No tickets are issued until payment is completed in the next
              milestone. Your spot is not held before payment confirmation.
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
              <Link
                to={`/orders/${confirmedOrder.id}`}
                className={styles.primaryBtn}
              >
                View Order Details
              </Link>
              <Link to="/orders" className={styles.secondaryBtn}>
                Go to My Orders
              </Link>
            </div>
          </aside>
        </div>
      </section>
    );
  }

  const eventEnded = new Date(event.endTime).getTime() <= renderedAt;
  const maxSelectableQty = activeTier
    ? Math.min(10, Math.max(1, activeTier.available))
    : 1;
  const selectedTierOpen = activeTier
    ? isTierOpenForSale(activeTier, renderedAt)
    : false;
  const estimatedTotalPaisa = activeTier ? activeTier.pricePaisa * quantity : 0;

  return (
    <section className={styles.page}>
      <Link to={`/events/${event.id}`} className={styles.backLink}>
        ← Back to {event.title}
      </Link>

      <div>
        <span className={styles.kicker}>TICKET CHECKOUT</span>
        <h1 className={styles.title}>{event.title}</h1>
        <p className={styles.subtitle}>
          {formatEventDateRange(event.startTime, event.endTime)} · {event.venue}
        </p>
      </div>

      {eventEnded ? (
        <AuthBanner
          tone="error"
          title="Event Ended"
          message="This event has already ended and is no longer accepting orders."
        />
      ) : null}

      {submitError ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
          <AuthBanner tone="error" message={submitError.message} />
          {submitError.blockingOrderId ? (
            <div>
              <Link
                to={`/orders/${submitError.blockingOrderId}`}
                className={styles.secondaryBtn}
              >
                View Pending Order
              </Link>
            </div>
          ) : null}
        </div>
      ) : null}

      <form onSubmit={(e) => void handleSubmit(e)} className={styles.layoutGrid} noValidate>
        <div className={styles.card}>
          <div>
            <h2 className={styles.sectionTitle}>1. Select Ticket Type</h2>
            <p className={styles.helperText}>
              One ticket type per order (1–10 tickets). Prices are calculated
              server-side.
            </p>
          </div>

          {ticketTypes.length === 0 ? (
            <p className={styles.muted}>No ticket types available for checkout.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
              {ticketTypes.map((tier) => {
                const open = isTierOpenForSale(tier, renderedAt);
                const selected = activeTier?.id === tier.id;
                return (
                  <label
                    key={tier.id}
                    className={`${styles.tierOption} ${
                      selected ? styles.tierOptionSelected : ''
                    } ${!open ? styles.tierOptionDisabled : ''}`}
                  >
                    <div style={{ display: 'flex', gap: '0.65rem', alignItems: 'flex-start' }}>
                      <input
                        type="radio"
                        name="ticketType"
                        value={tier.id}
                        checked={selected}
                        disabled={submitting}
                        onChange={() => handleSelectTier(tier)}
                      />
                      <div>
                        <strong>{tier.name}</strong>
                        <div className={styles.helperText}>
                          {tier.available <= 0
                            ? 'Sold out'
                            : open
                              ? `${tier.available} remaining`
                              : tier.salesStartAt &&
                                  new Date(tier.salesStartAt).getTime() > renderedAt
                                ? `Sales open ${formatEventDateTime(tier.salesStartAt)}`
                                : 'Sales window closed'}
                        </div>
                      </div>
                    </div>
                    <span className={styles.priceValue}>
                      {formatPricePkr(tier.pricePaisa)}
                    </span>
                  </label>
                );
              })}
            </div>
          )}

          <div className={styles.field}>
            <label htmlFor="checkout-qty" className={styles.labelText}>
              2. Quantity (1–10)
            </label>
            <select
              id="checkout-qty"
              value={quantity}
              disabled={submitting || !activeTier}
              onChange={(e) =>
                handleQuantityChange(Number.parseInt(e.target.value, 10))
              }
              className={styles.select}
            >
              {Array.from({ length: maxSelectableQty }, (_, i) => i + 1).map(
                (qty) => (
                  <option key={qty} value={qty}>
                    {qty} {qty === 1 ? 'ticket' : 'tickets'}
                  </option>
                ),
              )}
            </select>
          </div>

          <div className={styles.form}>
            <div>
              <h2 className={styles.sectionTitle}>3. Attendee Names</h2>
              <p className={styles.helperText}>
                Enter one full name per ticket ({quantity} required). No CNIC or
                ID number is collected.
              </p>
            </div>

            {Array.from({ length: quantity }, (_, idx) => (
              <div key={idx} className={styles.field}>
                <label
                  htmlFor={`attendee-name-${idx}`}
                  className={styles.labelText}
                >
                  Ticket #{idx + 1} Attendee Name
                </label>
                <input
                  id={`attendee-name-${idx}`}
                  type="text"
                  maxLength={100}
                  placeholder="Full name (2–100 chars)"
                  disabled={submitting}
                  value={attendeeNames[idx] ?? ''}
                  onChange={(e) => handleAttendeeChange(idx, e.target.value)}
                  className={`${styles.input} ${
                    fieldErrors[`attendee_${idx}`] ? styles.inputInvalid : ''
                  }`}
                />
                {fieldErrors[`attendee_${idx}`] ? (
                  <span className={styles.fieldError}>
                    {fieldErrors[`attendee_${idx}`]}
                  </span>
                ) : null}
              </div>
            ))}
          </div>
        </div>

        <aside className={styles.summaryCard}>
          <h2 className={styles.sectionTitle}>Checkout Summary</h2>
          <dl className={styles.dl}>
            <div className={styles.dlRow}>
              <dt className={styles.muted}>Tier</dt>
              <dd>
                <strong>{activeTier?.name ?? '—'}</strong>
              </dd>
            </div>
            <div className={styles.dlRow}>
              <dt className={styles.muted}>Quantity</dt>
              <dd className={styles.mono}>{quantity}</dd>
            </div>
            <div className={styles.dlRow}>
              <dt className={styles.muted}>Estimated total</dt>
              <dd className={styles.priceValue}>
                {formatPricePkr(estimatedTotalPaisa)}
              </dd>
            </div>
          </dl>

          <p className={styles.helperText}>
            Final total and currency are computed by Eventora when your order is
            created. Pending orders expire in 15 minutes and do not reserve
            inventory.
          </p>

          <button
            type="submit"
            disabled={submitting || !activeTier || !selectedTierOpen || eventEnded}
            className={styles.primaryBtn}
          >
            {submitting ? 'Creating Order…' : 'Create Pending Order'}
          </button>
        </aside>
      </form>
    </section>
  );
}
