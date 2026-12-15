import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import { parseApiError } from '../../api/api-errors';
import {
  formatOrderStatus,
  formatPaymentProvider,
  formatPaymentStatus,
  formatTicketStatus,
} from '../../utils/status-labels';
import { AuthBanner } from '../auth/components/AuthBanner';
import {
  formatEventDateRange,
  formatEventDateTime,
  formatPricePkr,
} from '../events/events.formatters';
import { QrCodeCanvas } from '../tickets/QrCodeCanvas';
import { statusBadgeClass } from './order-status-badge';
import {
  cancelPendingOrder,
  fetchMyOrderDetails,
  performPaymentRedirect,
  startOrderPayment,
} from './orders.api';
import afterhours from '../../styles/Afterhours.module.css';
import styles from './CustomerOrders.module.css';

function getCountdownLabel(expiresAtIso: string, nowMs: number): string {
  const diffSec = Math.max(
    0,
    Math.floor((new Date(expiresAtIso).getTime() - nowMs) / 1000),
  );
  if (diffSec === 0) return 'Checkout window elapsed';
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return `${mins}m ${String(secs).padStart(2, '0')}s left`;
}

export function OrderDetailPage() {
  const { orderId = '' } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [startingPayment, setStartingPayment] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [cancelMessage, setCancelMessage] = useState<string | null>(null);
  const returnedFromGateway = searchParams.get('payment') === 'returned';

  const detailQuery = useQuery({
    queryKey: ['orders', 'detail', orderId],
    queryFn: () => fetchMyOrderDetails(orderId),
    enabled: Boolean(orderId),
    retry: false,
    refetchInterval: (query) => {
      const data = query.state.data;
      if (
        data?.status === 'PENDING_PAYMENT' &&
        data.payment &&
        (data.payment.status === 'INITIATED' ||
          data.payment.status === 'PENDING')
      ) {
        return 3000;
      }
      return false;
    },
  });

  useEffect(() => {
    if (detailQuery.data?.status !== 'PENDING_PAYMENT') return;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [detailQuery.data?.status]);

  if (detailQuery.isLoading) {
    return (
      <section className={`${afterhours.theme} ${styles.page}`}>
        <div className={`${styles.card} ${styles.stateCard}`} role="status">
          Loading order details…
        </div>
      </section>
    );
  }

  if (detailQuery.isError || !detailQuery.data) {
    return (
      <section className={`${afterhours.theme} ${styles.page}`}>
        <Link to="/orders" className={styles.backLink}>
          ← Back to My Orders
        </Link>
        <AuthBanner
          tone="error"
          title="Order Unavailable"
          message={
            detailQuery.error
              ? parseApiError(detailQuery.error).message
              : 'Order not found.'
          }
        />
      </section>
    );
  }

  const order = detailQuery.data;
  const isUnexpiredPending =
    order.status === 'PENDING_PAYMENT' &&
    new Date(order.expiresAt).getTime() > nowMs;
  const canStartPayment =
    isUnexpiredPending && !order.payment && order.event.status === 'PUBLISHED';
  const canCancelUnpaid = order.status === 'PENDING_PAYMENT' && !order.payment;
  const isPaymentVerifying =
    order.status === 'PENDING_PAYMENT' &&
    Boolean(order.payment) &&
    (order.payment?.status === 'INITIATED' ||
      order.payment?.status === 'PENDING');
  const isLocallyElapsedUnpaid =
    order.status === 'PENDING_PAYMENT' && !order.payment && !isUnexpiredPending;

  async function handleStartPayment() {
    if (startingPayment || cancelling) return;
    setPayError(null);
    setCancelMessage(null);
    setStartingPayment(true);
    try {
      const response = await startOrderPayment(order.id);
      await queryClient.invalidateQueries({ queryKey: ['orders'] });
      performPaymentRedirect(response.redirect, (to) => navigate(to));
    } catch (error) {
      setPayError(parseApiError(error).message);
      await queryClient.invalidateQueries({ queryKey: ['orders'] });
      setStartingPayment(false);
    }
  }

  async function handleCancelOrder() {
    if (cancelling || startingPayment) return;
    setPayError(null);
    setCancelMessage(null);
    setCancelling(true);
    try {
      await cancelPendingOrder(order.id);
      await queryClient.invalidateQueries({ queryKey: ['orders'] });
      await detailQuery.refetch();
      setCancelMessage(
        'This unpaid order has been safely cancelled. You can now start a fresh checkout.',
      );
    } catch (error) {
      setPayError(parseApiError(error).message);
      await detailQuery.refetch();
    } finally {
      setCancelling(false);
    }
  }

  return (
    <section className={`${afterhours.theme} ${styles.page}`}>
      <Link to="/orders" className={styles.backLink}>
        ← Back to My Orders
      </Link>

      <header className={styles.detailHeading}>
        <div>
          <span className={styles.kicker}>ORDER DETAILS</span>
          <h1 className={styles.title}>{order.event.title}</h1>
          <p className={styles.orderReference}>
            <span>Order reference</span>
            <span className={styles.mono}>{order.id}</span>
          </p>
        </div>
        <span
          className={`${statusBadgeClass(order.status)} ${styles.statusBadge}`}
        >
          {formatOrderStatus(order.status)}
        </span>
      </header>

      {isPaymentVerifying ? (
        <AuthBanner
          tone="info"
          title={
            returnedFromGateway
              ? 'Verifying Payment Status'
              : 'Payment Attempt In Progress'
          }
          message="A payment attempt has already been started for this order and is awaiting provider verification. A duplicate payment or cancellation is disabled until the gateway returns a final status or the order closes."
        />
      ) : null}

      {cancelMessage ? (
        <AuthBanner
          tone="info"
          title="Order Cancelled"
          message={cancelMessage}
        />
      ) : null}

      {isLocallyElapsedUnpaid ? (
        <AuthBanner
          tone="warning"
          title="Checkout Window Elapsed"
          message="The 15-minute checkout window elapsed without a payment attempt. You can start a new checkout or cancel this unpaid order."
          action={
            order.event.status === 'PUBLISHED' ? (
              <Link
                to={`/events/${order.event.id}/checkout`}
                className={styles.secondaryBtn}
              >
                Start New Checkout →
              </Link>
            ) : undefined
          }
        />
      ) : null}

      {returnedFromGateway && order.status === 'PAID' ? (
        <AuthBanner
          tone="success"
          title="Payment Confirmed"
          message="Your payment has been verified server-side and your QR tickets are ready below."
        />
      ) : null}

      {order.status === 'EXPIRED' ? (
        <AuthBanner
          tone="warning"
          title="Closed Without Payment"
          message={
            order.payment?.status === 'FAILED'
              ? 'Your payment attempt was declined or failed, and this checkout order is now closed.'
              : 'This checkout window elapsed without a completed payment. No inventory was reserved or charged.'
          }
          action={
            order.event.status === 'PUBLISHED' ? (
              <Link
                to={`/events/${order.event.id}/checkout`}
                className={styles.secondaryBtn}
              >
                Start New Checkout →
              </Link>
            ) : undefined
          }
        />
      ) : null}

      {order.status === 'REVIEW_REQUIRED' ? (
        <AuthBanner
          tone="warning"
          title="Order Under Organizer Review"
          message="Your payment needs manual verification by the event organizer. You will receive a notification once tickets are issued or a manual refund is started."
          action={
            <Link
              to={`/support?orderId=${order.id}&title=${encodeURIComponent(order.event.title)}`}
              className={styles.secondaryBtn}
            >
              Contact Organizer →
            </Link>
          }
        />
      ) : null}

      {order.status === 'REFUND_PENDING' ? (
        <AuthBanner
          tone="info"
          title="Manual Refund In Progress"
          message="The organizer has initiated a manual refund outside Eventora and will mark this order refunded once completed."
        />
      ) : null}

      {order.status === 'REFUNDED' ? (
        <AuthBanner
          tone="info"
          title="Order Refunded"
          message="The organizer has marked this order as manually refunded."
        />
      ) : null}

      {order.event.status === 'CANCELLED' ? (
        <AuthBanner
          tone="error"
          title="Event Cancelled"
          message="This event has been cancelled by the organizer."
        />
      ) : null}

      <div className={styles.layoutGrid}>
        <div className={styles.card}>
          <div>
            <h2 className={styles.sectionTitle}>
              Price Snapshot &amp; Schedule
            </h2>
            <p className={styles.helperText}>
              Unit price and total are locked at checkout time.
            </p>
          </div>

          <dl className={styles.dl}>
            <div className={styles.dlRow}>
              <dt className={styles.muted}>Event schedule</dt>
              <dd>
                {formatEventDateRange(
                  order.event.startTime,
                  order.event.endTime,
                )}
              </dd>
            </div>
            <div className={styles.dlRow}>
              <dt className={styles.muted}>Venue</dt>
              <dd>{order.event.venue}</dd>
            </div>
            <div className={styles.dlRow}>
              <dt className={styles.muted}>Ticket tier</dt>
              <dd>
                <strong>{order.ticketType.name}</strong>
              </dd>
            </div>
            <div className={styles.dlRow}>
              <dt className={styles.muted}>Quantity</dt>
              <dd className={styles.mono}>{order.quantity}</dd>
            </div>
            <div className={styles.dlRow}>
              <dt className={styles.muted}>Unit price snapshot</dt>
              <dd className={styles.mono}>
                {formatPricePkr(order.unitPricePaisa)}
              </dd>
            </div>
            <div className={styles.dlRow}>
              <dt className={styles.muted}>Total amount</dt>
              <dd className={styles.priceValue}>
                {formatPricePkr(order.totalAmountPaisa)}
              </dd>
            </div>
            <div className={styles.dlRow}>
              <dt className={styles.muted}>Created at</dt>
              <dd className={styles.mono}>
                {formatEventDateTime(order.createdAt)}
              </dd>
            </div>
            <div className={styles.dlRow}>
              <dt className={styles.muted}>Checkout expires</dt>
              <dd className={styles.mono}>
                {formatEventDateTime(order.expiresAt)}
                {order.status === 'PENDING_PAYMENT'
                  ? ` (${getCountdownLabel(order.expiresAt, nowMs)})`
                  : ''}
              </dd>
            </div>
            {order.paidAt ? (
              <div className={styles.dlRow}>
                <dt className={styles.muted}>Paid at</dt>
                <dd className={styles.mono}>
                  {formatEventDateTime(order.paidAt)}
                </dd>
              </div>
            ) : null}
          </dl>

          <div>
            <h3 className={styles.subsectionTitle}>
              Attendees ({order.attendees.length})
            </h3>
            <ul className={styles.attendeeList}>
              {order.attendees.map((attendee) => (
                <li key={attendee.seqNo} className={styles.attendeeItem}>
                  <span className={styles.mono}>#{attendee.seqNo}</span>
                  <span>{attendee.name}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <aside className={styles.summaryCard}>
          <h2 className={styles.sectionTitle}>Payment &amp; Tickets</h2>
          {payError ? <AuthBanner tone="error" message={payError} /> : null}

          {order.payment ? (
            <dl className={styles.dl}>
              <div className={styles.dlRow}>
                <dt className={styles.muted}>Provider</dt>
                <dd>{formatPaymentProvider(order.payment.provider)}</dd>
              </div>
              <div className={styles.dlRow}>
                <dt className={styles.muted}>Payment status</dt>
                <dd>{formatPaymentStatus(order.payment.status)}</dd>
              </div>
              <div className={styles.dlRow}>
                <dt className={styles.muted}>Merchant ref</dt>
                <dd className={styles.mono}>
                  {order.payment.merchantReference}
                </dd>
              </div>
              {order.payment.providerReference ? (
                <div className={styles.dlRow}>
                  <dt className={styles.muted}>Provider ref</dt>
                  <dd className={styles.mono}>
                    {order.payment.providerReference}
                  </dd>
                </div>
              ) : null}
            </dl>
          ) : (
            <p className={styles.muted}>
              {canStartPayment
                ? 'No payment initiated yet. Complete payment before checkout expiry to issue your QR tickets.'
                : 'No payment record found for this order.'}
            </p>
          )}

          {order.status === 'PENDING_PAYMENT' &&
          order.payment &&
          (order.payment.status === 'INITIATED' ||
            order.payment.status === 'PENDING') ? (
            <p className={styles.helperText}>
              Checking payment status automatically every 3 seconds…
            </p>
          ) : null}

          {canStartPayment ? (
            <button
              type="button"
              disabled={startingPayment || cancelling}
              onClick={() => void handleStartPayment()}
              className={styles.primaryBtn}
            >
              {startingPayment ? 'Starting Payment…' : 'Pay Now →'}
            </button>
          ) : null}

          {canCancelUnpaid ? (
            <button
              type="button"
              disabled={cancelling || startingPayment}
              onClick={() => void handleCancelOrder()}
              className={styles.secondaryBtn}
            >
              {cancelling ? 'Cancelling Order…' : 'Cancel Order'}
            </button>
          ) : null}

          {order.tickets.length > 0 ? (
            <div className={styles.issuedTickets}>
              <div className={styles.ticketHeading}>
                <h3 className={styles.subsectionTitle}>
                  Issued Tickets ({order.tickets.length})
                </h3>
                <Link
                  to={`/tickets?eventId=${order.event.id}`}
                  className={styles.secondaryBtn}
                >
                  Open in My Tickets
                </Link>
              </div>
              {order.tickets.map((ticket) => (
                <div key={ticket.id} className={styles.ticketCard}>
                  <div className={styles.ticketHeading}>
                    <strong>{ticket.attendeeName}</strong>
                    <span className={styles.helperText}>
                      {formatTicketStatus(ticket.status)}
                    </span>
                  </div>
                  {ticket.qrValue && ticket.status === 'ISSUED' ? (
                    <div className={styles.qrFrame}>
                      <QrCodeCanvas
                        value={ticket.qrValue}
                        size={140}
                        alt={`QR code for ${ticket.attendeeName}`}
                      />
                    </div>
                  ) : null}
                  <Link
                    to={`/tickets/${ticket.id}`}
                    className={styles.secondaryBtn}
                  >
                    View Ticket Details
                  </Link>
                </div>
              ))}
            </div>
          ) : null}

          <Link
            to={`/support?orderId=${order.id}&title=${encodeURIComponent(order.event.title)}`}
            className={styles.secondaryBtn}
          >
            Contact Organizer
          </Link>

          {order.event.status === 'PUBLISHED' ? (
            <Link
              to={`/events/${order.event.id}`}
              className={styles.secondaryBtn}
            >
              View Public Event
            </Link>
          ) : null}
        </aside>
      </div>
    </section>
  );
}
