import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useEffect, useState } from 'react';
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import { parseApiError } from '../../api/api-errors';
import { formatOrderStatus } from '../../utils/status-labels';
import { AuthBanner } from '../auth/components/AuthBanner';
import { fetchPublicEventDetails } from '../events/events.api';
import {
  formatEventDateRange,
  formatEventDateTime,
  formatPricePkr,
} from '../events/events.formatters';
import type { PublicTicketType } from '../events/events.types';
import {
  cancelPendingOrder,
  createCheckoutOrder,
  fetchMyOrders,
  performPaymentRedirect,
  startOrderPayment,
} from '../orders/orders.api';
import afterhours from '../../styles/Afterhours.module.css';
import styles from './Checkout.module.css';
import type { CheckoutOrder, OrderListItem } from '../orders/orders.types';
import {
  getTierUnavailableReason,
  isTierOpenForSale,
  selectActiveEligibleTier,
} from './checkout.utils';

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
  const navigate = useNavigate();
  const requestedTierId = searchParams.get('ticketTypeId') ?? '';
  const queryClient = useQueryClient();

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
  const [startingPayment, setStartingPayment] = useState(false);
  const [cancellingOrderId, setCancellingOrderId] = useState<string | null>(
    null,
  );
  const [payError, setPayError] = useState<string | null>(null);
  const [recoveryNotice, setRecoveryNotice] = useState<string | null>(null);
  const [confirmedOrder, setConfirmedOrder] = useState<CheckoutOrder | null>(
    null,
  );

  const eventQuery = useQuery({
    queryKey: ['events', 'public', 'detail', eventId],
    queryFn: () => fetchPublicEventDetails(eventId),
    enabled: Boolean(eventId),
    retry: false,
  });

  const pendingOrdersQuery = useQuery({
    queryKey: ['orders', 'mine', 'event-pending', eventId],
    queryFn: () =>
      fetchMyOrders({
        eventId,
        status: 'PENDING_PAYMENT',
        page: 1,
        limit: 10,
      }),
    enabled: Boolean(eventId),
    retry: false,
  });

  useEffect(() => {
    const hasPendingList = (pendingOrdersQuery.data?.items.length ?? 0) > 0;
    const intervalMs = confirmedOrder || hasPendingList ? 1000 : 15_000;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [confirmedOrder, pendingOrdersQuery.data?.items.length]);

  const event = eventQuery.data;
  const ticketTypes = event?.ticketTypes ?? [];
  const eventEndedFromLoad = event
    ? new Date(event.endTime).getTime() <= nowMs
    : false;
  const hasEligibleTier =
    !eventEndedFromLoad && ticketTypes.some((t) => isTierOpenForSale(t, nowMs));
  const activeTier = selectActiveEligibleTier(
    ticketTypes,
    selectedTierId,
    requestedTierId,
    nowMs,
    eventEndedFromLoad,
  );
  const requestedTier = requestedTierId
    ? (ticketTypes.find((t) => t.id === requestedTierId) ?? null)
    : null;
  const requestedTierUnavailableReason =
    requestedTier && !isTierOpenForSale(requestedTier, nowMs)
      ? getTierUnavailableReason(requestedTier, nowMs, eventEndedFromLoad)
      : null;

  function handleSelectTier(tier: PublicTicketType) {
    const checkNow = Date.now();
    if (
      (event && new Date(event.endTime).getTime() <= checkNow) ||
      !isTierOpenForSale(tier, checkNow)
    ) {
      setNowMs(checkNow);
      return;
    }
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
    if (!event || submitting) return;

    const submitNow = Date.now();
    setNowMs(submitNow);
    setSubmitError(null);

    const endedAtSubmit = new Date(event.endTime).getTime() <= submitNow;
    if (endedAtSubmit) {
      setSubmitError({
        message:
          'This event has already ended and is no longer accepting orders.',
      });
      return;
    }

    if (!activeTier || !isTierOpenForSale(activeTier, submitNow)) {
      const reason = activeTier
        ? getTierUnavailableReason(activeTier, submitNow, endedAtSubmit)
        : 'No eligible ticket tier is available for checkout.';
      setSubmitError({
        message: reason
          ? `Selected ticket tier is unavailable (${reason}).`
          : 'No eligible ticket tier is available for checkout.',
      });
      return;
    }

    if (quantity < 1 || quantity > Math.min(10, activeTier.available)) {
      setSubmitError({
        message: `Only ${activeTier.available} tickets remain in "${activeTier.name}". Reduce your quantity to continue.`,
      });
      return;
    }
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
    return (
      <section className={`${afterhours.theme} ${styles.page}`}>
        <div className={`${styles.card} ${styles.stateCard}`} role="status">
          Loading checkout…
        </div>
      </section>
    );
  }

  if (eventQuery.isError || !event) {
    return (
      <section className={`${afterhours.theme} ${styles.page}`}>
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

  async function handleStartPayment(orderId: string) {
    if (startingPayment || cancellingOrderId) return;
    setPayError(null);
    setRecoveryNotice(null);
    setStartingPayment(true);
    try {
      const response = await startOrderPayment(orderId);
      await queryClient.invalidateQueries({ queryKey: ['orders'] });
      performPaymentRedirect(response.redirect, (to) => navigate(to));
    } catch (error) {
      setPayError(parseApiError(error).message);
      await queryClient.invalidateQueries({ queryKey: ['orders'] });
      setStartingPayment(false);
    }
  }

  async function handleCancelOrder(orderId: string, clearConfirmed = false) {
    if (cancellingOrderId || startingPayment) return;
    setPayError(null);
    setRecoveryNotice(null);
    setCancellingOrderId(orderId);
    try {
      await cancelPendingOrder(orderId);
      if (clearConfirmed) {
        setConfirmedOrder(null);
      }
      await queryClient.invalidateQueries({ queryKey: ['orders'] });
      setRecoveryNotice(
        'Your previous unpaid pending order was cancelled. You can now submit a new order.',
      );
    } catch (error) {
      setPayError(parseApiError(error).message);
      await queryClient.invalidateQueries({ queryKey: ['orders'] });
    } finally {
      setCancellingOrderId(null);
    }
  }

  const eventPendingOrders: OrderListItem[] =
    pendingOrdersQuery.data?.items ?? [];
  const recoverablePendingOrders = eventPendingOrders.filter(
    (item) =>
      item.status === 'PENDING_PAYMENT' &&
      item.paymentStatus === null &&
      new Date(item.expiresAt).getTime() > nowMs,
  );
  const verifyingPendingOrders = eventPendingOrders.filter(
    (item) =>
      item.status === 'PENDING_PAYMENT' &&
      (item.paymentStatus === 'INITIATED' || item.paymentStatus === 'PENDING'),
  );

  if (confirmedOrder) {
    const orderExpired = new Date(confirmedOrder.expiresAt).getTime() <= nowMs;
    const matchedPending = eventPendingOrders.find(
      (item) => item.id === confirmedOrder.id,
    );
    const paymentStarted =
      matchedPending?.paymentStatus === 'INITIATED' ||
      matchedPending?.paymentStatus === 'PENDING';
    return (
      <section className={`${afterhours.theme} ${styles.page}`}>
        <Link to={`/events/${event.id}`} className={styles.backLink}>
          ← Back to Event Details
        </Link>

        <header className={styles.checkoutHeading}>
          <span className={styles.kicker}>ORDER CONFIRMATION</span>
          <h1 className={styles.title}>{confirmedOrder.event.title}</h1>
          <p className={styles.subtitle}>
            Review your server-calculated order details below.
          </p>
        </header>

        {paymentStarted ? (
          <AuthBanner
            tone="info"
            title="Payment Attempt Already In Progress"
            message="A payment has already been initiated for this pending order and is awaiting verification. Check the order status page instead of starting a duplicate payment."
          />
        ) : confirmedOrder.reused ? (
          <AuthBanner
            tone="info"
            title="Existing Pending Order Reused"
            message="You already had an active pending order for this ticket tier. Eventora kept its original quantity, price snapshot, expiry time, and attendee names. You can pay now or cancel it to start fresh."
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
              <span className={styles.badgePending}>
                {formatOrderStatus(confirmedOrder.status)}
              </span>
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
              <h3 className={styles.subsectionTitle}>Attendee Names</h3>
              <ul className={styles.attendeeList}>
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
              {orderExpired
                ? 'This order checkout window has elapsed. Start a new order from the event page if tickets remain available.'
                : 'Proceed to payment before the 15-minute checkout window ends. Tickets are issued immediately after verified payment confirmation.'}
            </p>
            {payError ? <AuthBanner tone="error" message={payError} /> : null}
            <div className={styles.stack}>
              {paymentStarted ? (
                <Link
                  to={`/orders/${confirmedOrder.id}`}
                  className={styles.primaryBtn}
                >
                  Check Payment Status →
                </Link>
              ) : (
                <>
                  {!orderExpired ? (
                    <button
                      type="button"
                      disabled={startingPayment || Boolean(cancellingOrderId)}
                      onClick={() => void handleStartPayment(confirmedOrder.id)}
                      className={styles.primaryBtn}
                    >
                      {startingPayment ? 'Starting Payment…' : 'Pay Now →'}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    disabled={Boolean(cancellingOrderId) || startingPayment}
                    onClick={() =>
                      void handleCancelOrder(confirmedOrder.id, true)
                    }
                    className={styles.secondaryBtn}
                  >
                    {cancellingOrderId === confirmedOrder.id
                      ? 'Cancelling Order…'
                      : 'Cancel Order & Start Fresh'}
                  </button>
                </>
              )}
              <Link
                to={`/orders/${confirmedOrder.id}`}
                className={styles.secondaryBtn}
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

  const eventEnded = new Date(event.endTime).getTime() <= nowMs;
  const maxSelectableQty = activeTier
    ? Math.min(10, Math.max(1, activeTier.available))
    : 1;
  const selectedTierOpen = activeTier
    ? isTierOpenForSale(activeTier, nowMs)
    : false;
  const estimatedTotalPaisa = activeTier ? activeTier.pricePaisa * quantity : 0;

  return (
    <section className={`${afterhours.theme} ${styles.page}`}>
      <Link to={`/events/${event.id}`} className={styles.backLink}>
        ← Back to {event.title}
      </Link>

      <header className={styles.checkoutHeading}>
        <span className={styles.kicker}>TICKET CHECKOUT</span>
        <h1 className={styles.title}>{event.title}</h1>
        <p className={styles.subtitle}>
          {formatEventDateRange(event.startTime, event.endTime)} · {event.venue}
        </p>
      </header>

      {eventEnded ? (
        <AuthBanner
          tone="error"
          title="Event Ended"
          message="This event has already ended and is no longer accepting orders."
        />
      ) : !hasEligibleTier ? (
        <AuthBanner
          tone="warning"
          title="No Ticket Tiers Available for Checkout"
          message="All ticket tiers for this event are currently sold out or outside their active sales window."
        />
      ) : requestedTierUnavailableReason && requestedTier ? (
        <AuthBanner
          tone="info"
          title="Requested Ticket Tier Unavailable"
          message={`"${requestedTier.name}" is unavailable (${requestedTierUnavailableReason}). Another eligible tier was selected below.`}
        />
      ) : null}

      {recoveryNotice ? (
        <AuthBanner tone="success" message={recoveryNotice} />
      ) : null}

      {payError ? <AuthBanner tone="error" message={payError} /> : null}

      {recoverablePendingOrders.length > 0 ? (
        <div className={styles.card}>
          <span className={styles.kicker}>RESUME OR CANCEL PENDING ORDER</span>
          <h2 className={styles.sectionTitle}>
            You Have an Unpaid Pending Order for This Event
          </h2>
          <p className={styles.muted}>
            Resume payment using your existing order ID below, or cancel it
            safely to change ticket tier, quantity, or attendee names.
          </p>
          <div className={styles.pendingList}>
            {recoverablePendingOrders.map((pending) => {
              const isCancelling = cancellingOrderId === pending.id;
              return (
                <div key={pending.id} className={styles.pendingItem}>
                  <div>
                    <strong>
                      {pending.ticketType.name} · {pending.quantity}{' '}
                      {pending.quantity === 1 ? 'ticket' : 'tickets'} ·{' '}
                      {formatPricePkr(pending.totalAmountPaisa)}
                    </strong>
                    <div className={styles.helperText}>
                      {formatExpiryCountdown(pending.expiresAt, nowMs)} · Order{' '}
                      <span className={styles.mono}>{pending.id}</span>
                    </div>
                  </div>
                  <div className={styles.pendingActions}>
                    <button
                      type="button"
                      disabled={startingPayment || Boolean(cancellingOrderId)}
                      onClick={() => void handleStartPayment(pending.id)}
                      className={styles.primaryBtn}
                    >
                      {startingPayment ? 'Starting Payment…' : 'Pay Now →'}
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(cancellingOrderId) || startingPayment}
                      onClick={() => void handleCancelOrder(pending.id)}
                      className={styles.secondaryBtn}
                    >
                      {isCancelling ? 'Cancelling…' : 'Cancel Order'}
                    </button>
                    <Link
                      to={`/orders/${pending.id}`}
                      className={styles.secondaryBtn}
                    >
                      View
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {verifyingPendingOrders.length > 0 ? (
        <AuthBanner
          tone="info"
          title="Payment Verification In Progress"
          message="You have a pending order for this event whose payment attempt is already awaiting gateway verification. Check your order status instead of creating a duplicate order."
          action={
            <Link
              to={`/orders/${verifyingPendingOrders[0]!.id}`}
              className={styles.secondaryBtn}
            >
              Check Payment Status →
            </Link>
          }
        />
      ) : null}

      {submitError ? (
        <div className={styles.stack}>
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

      <form
        onSubmit={(e) => void handleSubmit(e)}
        className={styles.layoutGrid}
        noValidate
      >
        <div className={`${styles.card} ${styles.formCard}`}>
          <div>
            <h2
              id="checkout-ticket-type-heading"
              className={styles.sectionTitle}
            >
              1. Select Ticket Type
            </h2>
            <p className={styles.helperText}>
              One ticket type per order (1–10 tickets). Prices are calculated
              server-side.
            </p>
          </div>

          {ticketTypes.length === 0 ? (
            <p className={styles.muted}>
              No ticket types available for checkout.
            </p>
          ) : (
            <div
              className={styles.tierList}
              role="radiogroup"
              aria-labelledby="checkout-ticket-type-heading"
            >
              {ticketTypes.map((tier) => {
                const open = !eventEnded && isTierOpenForSale(tier, nowMs);
                const selected = activeTier?.id === tier.id;
                const unavailableReason = getTierUnavailableReason(
                  tier,
                  nowMs,
                  eventEnded,
                );
                return (
                  <label
                    key={tier.id}
                    className={`${styles.tierOption} ${
                      selected ? styles.tierOptionSelected : ''
                    } ${!open ? styles.tierOptionDisabled : ''}`}
                  >
                    <div className={styles.tierMain}>
                      <input
                        type="radio"
                        name="ticketType"
                        value={tier.id}
                        checked={selected}
                        disabled={submitting || !open}
                        onChange={() => handleSelectTier(tier)}
                      />
                      <div>
                        <strong>{tier.name}</strong>
                        <div className={styles.helperText}>
                          {open
                            ? `${tier.available} remaining`
                            : (unavailableReason ?? 'Unavailable')}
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
              disabled={
                submitting || !activeTier || !selectedTierOpen || eventEnded
              }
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
              <p id="checkout-attendee-help" className={styles.helperText}>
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
                  aria-invalid={!!fieldErrors[`attendee_${idx}`]}
                  aria-describedby={
                    fieldErrors[`attendee_${idx}`]
                      ? `attendee-error-${idx}`
                      : 'checkout-attendee-help'
                  }
                  disabled={
                    submitting || !activeTier || !selectedTierOpen || eventEnded
                  }
                  value={attendeeNames[idx] ?? ''}
                  onChange={(e) => handleAttendeeChange(idx, e.target.value)}
                  className={`${styles.input} ${
                    fieldErrors[`attendee_${idx}`] ? styles.inputInvalid : ''
                  }`}
                />
                {fieldErrors[`attendee_${idx}`] ? (
                  <span
                    id={`attendee-error-${idx}`}
                    className={styles.fieldError}
                    role="alert"
                  >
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
            disabled={
              submitting ||
              !activeTier ||
              !selectedTierOpen ||
              eventEnded ||
              !hasEligibleTier
            }
            className={styles.primaryBtn}
          >
            {submitting ? 'Creating Order…' : 'Create Pending Order'}
          </button>
        </aside>
      </form>
    </section>
  );
}
