import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { parseApiError } from '../../api/api-errors';
import {
  formatOrderStatus,
  formatPaymentStatus,
} from '../../utils/status-labels';
import { AuthBanner } from '../auth/components/AuthBanner';
import {
  formatEventDateTime,
  formatPricePkr,
} from '../events/events.formatters';
import { statusBadgeClass } from './order-status-badge';
import {
  cancelPendingOrder,
  fetchMyOrders,
  performPaymentRedirect,
  startOrderPayment,
} from './orders.api';
import afterhours from '../../styles/Afterhours.module.css';
import styles from './CustomerOrders.module.css';
import type { OrderListItem, OrderStatus } from './orders.types';

const STATUS_FILTERS: Array<{ label: string; value: OrderStatus | '' }> = [
  { label: 'All Orders', value: '' },
  { label: 'Pending Payment', value: 'PENDING_PAYMENT' },
  { label: 'Paid', value: 'PAID' },
  { label: 'Expired', value: 'EXPIRED' },
  { label: 'Under Review', value: 'REVIEW_REQUIRED' },
  { label: 'Refund Pending', value: 'REFUND_PENDING' },
  { label: 'Refunded', value: 'REFUNDED' },
];

export function MyOrdersPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<OrderStatus | ''>('');
  const [page, setPage] = useState(1);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [actionBanner, setActionBanner] = useState<{
    tone: 'error' | 'success' | 'info';
    message: string;
    checkoutEventId?: string;
  } | null>(null);
  const paymentNotice = searchParams.get('payment');

  const ordersQuery = useQuery({
    queryKey: ['orders', 'mine', statusFilter, page],
    queryFn: () =>
      fetchMyOrders({
        status: statusFilter || undefined,
        page,
        limit: 20,
      }),
    retry: false,
  });

  const orders = ordersQuery.data?.items ?? [];
  const hasPendingOrders = orders.some((o) => o.status === 'PENDING_PAYMENT');

  useEffect(() => {
    if (!hasPendingOrders) return;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [hasPendingOrders]);

  async function handleResumePayment(order: OrderListItem) {
    if (busyOrderId) return;
    setActionBanner(null);
    setBusyOrderId(order.id);
    try {
      const response = await startOrderPayment(order.id);
      await queryClient.invalidateQueries({ queryKey: ['orders'] });
      performPaymentRedirect(response.redirect, (to) => navigate(to));
    } catch (error) {
      setActionBanner({
        tone: 'error',
        message: parseApiError(error).message,
      });
      await queryClient.invalidateQueries({ queryKey: ['orders'] });
      setBusyOrderId(null);
    }
  }

  async function handleCancelOrder(order: OrderListItem) {
    if (busyOrderId) return;
    setActionBanner(null);
    setBusyOrderId(order.id);
    try {
      await cancelPendingOrder(order.id);
      await queryClient.invalidateQueries({ queryKey: ['orders'] });
      setActionBanner({
        tone: 'info',
        message: `Unpaid order for "${order.event.title}" was cancelled safely. You can now start a new checkout anytime.`,
        checkoutEventId:
          order.event.status === 'PUBLISHED' ? order.event.id : undefined,
      });
    } catch (error) {
      setActionBanner({
        tone: 'error',
        message: parseApiError(error).message,
      });
      await queryClient.invalidateQueries({ queryKey: ['orders'] });
    } finally {
      setBusyOrderId(null);
    }
  }

  const meta = ordersQuery.data?.meta;
  const totalPages = meta ? Math.max(1, Math.ceil(meta.total / meta.limit)) : 1;

  return (
    <section className={`${afterhours.theme} ${styles.page}`}>
      <header className={styles.hero}>
        <div>
          <span className={styles.kicker}>MY ORDERS</span>
          <h1 className={styles.title}>Ticket Orders</h1>
          <p className={styles.subtitle}>
            Track your checkout orders, resume unpaid orders, or safely cancel
            abandoned checkouts.
          </p>
        </div>
        <Link to="/events" className={styles.primaryBtn}>
          Browse Events
        </Link>
      </header>

      {paymentNotice === 'unverified' ? (
        <AuthBanner
          tone="warning"
          title="Payment Return Could Not Be Verified"
          message="Browser redirects do not confirm payments on their own. Open your order below to inspect the server-verified payment status."
        />
      ) : null}

      {actionBanner ? (
        <AuthBanner
          tone={actionBanner.tone}
          message={actionBanner.message}
          action={
            actionBanner.checkoutEventId ? (
              <Link
                to={`/events/${actionBanner.checkoutEventId}/checkout`}
                className={styles.secondaryBtn}
              >
                Start New Checkout →
              </Link>
            ) : undefined
          }
        />
      ) : null}

      <div
        className={styles.filterRow}
        role="group"
        aria-label="Filter orders by status"
      >
        {STATUS_FILTERS.map((tab) => (
          <button
            key={tab.label}
            type="button"
            aria-pressed={statusFilter === tab.value}
            onClick={() => {
              setStatusFilter(tab.value);
              setPage(1);
            }}
            className={`${styles.chip} ${
              statusFilter === tab.value ? styles.chipActive : ''
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {ordersQuery.isError ? (
        <AuthBanner
          tone="error"
          title="Unable to Load Orders"
          message={parseApiError(ordersQuery.error).message}
        />
      ) : ordersQuery.isLoading ? (
        <div className={`${styles.card} ${styles.stateCard}`} role="status">
          Loading your orders…
        </div>
      ) : orders.length === 0 ? (
        <div className={`${styles.card} ${styles.stateCard}`} role="status">
          <span className={styles.stateMark} aria-hidden="true">
            ✳
          </span>
          <h2 className={styles.sectionTitle}>No Orders Found</h2>
          <p className={styles.muted}>
            {statusFilter
              ? `You have no orders with "${formatOrderStatus(statusFilter)}" status.`
              : 'When you start checkout for an event, your orders will appear here.'}
          </p>
        </div>
      ) : (
        <div className={styles.results}>
          <div className={styles.orderGrid}>
            {orders.map((order) => {
              const isUnexpiredPending =
                order.status === 'PENDING_PAYMENT' &&
                new Date(order.expiresAt).getTime() > nowMs;
              const canPayNow =
                isUnexpiredPending &&
                order.paymentStatus === null &&
                order.event.status === 'PUBLISHED';
              const canCancel =
                order.status === 'PENDING_PAYMENT' &&
                order.paymentStatus === null;
              const paymentInProgress =
                order.status === 'PENDING_PAYMENT' &&
                (order.paymentStatus === 'INITIATED' ||
                  order.paymentStatus === 'PENDING');
              const windowElapsedUnpaid =
                order.status === 'PENDING_PAYMENT' &&
                order.paymentStatus === null &&
                !isUnexpiredPending;
              const isBusy = busyOrderId === order.id;

              return (
                <article key={order.id} className={styles.orderCard}>
                  <div className={styles.orderCardHeading}>
                    <div className={styles.orderEvent}>
                      <h2 className={styles.orderTitle}>{order.event.title}</h2>
                      <p className={styles.helperText}>{order.event.venue}</p>
                    </div>
                    <div className={styles.orderStatus}>
                      <span
                        className={`${statusBadgeClass(order.status)} ${styles.statusBadge}`}
                      >
                        {windowElapsedUnpaid
                          ? 'Window Elapsed'
                          : formatOrderStatus(order.status)}
                      </span>
                      {order.status === 'PENDING_PAYMENT' ? (
                        <div className={styles.helperText}>
                          Payment: {formatPaymentStatus(order.paymentStatus)}
                        </div>
                      ) : null}
                    </div>
                  </div>
                  <dl className={styles.orderFacts}>
                    <div>
                      <dt>Ticket tier</dt>
                      <dd>{order.ticketType.name}</dd>
                    </div>
                    <div>
                      <dt>Tickets</dt>
                      <dd>{order.quantity}</dd>
                    </div>
                    <div>
                      <dt>Total amount</dt>
                      <dd className={styles.priceValue}>
                        {formatPricePkr(order.totalAmountPaisa)}
                      </dd>
                    </div>
                    <div className={styles.orderDates}>
                      <dt>Order dates</dt>
                      <dd>
                        <div>
                          Created {formatEventDateTime(order.createdAt)}
                        </div>
                        {order.status === 'PENDING_PAYMENT' ? (
                          <div>
                            {isUnexpiredPending
                              ? `Expires ${formatEventDateTime(order.expiresAt)}`
                              : 'Checkout window elapsed'}
                          </div>
                        ) : null}
                      </dd>
                    </div>
                  </dl>
                  <div className={styles.orderActions}>
                    {canPayNow ? (
                      <button
                        type="button"
                        disabled={Boolean(busyOrderId)}
                        onClick={() => void handleResumePayment(order)}
                        className={styles.primaryBtn}
                      >
                        {isBusy ? 'Starting…' : 'Pay Now'}
                      </button>
                    ) : null}
                    {canCancel ? (
                      <button
                        type="button"
                        disabled={Boolean(busyOrderId)}
                        onClick={() => void handleCancelOrder(order)}
                        className={styles.secondaryBtn}
                      >
                        {isBusy ? 'Cancelling…' : 'Cancel'}
                      </button>
                    ) : null}
                    {paymentInProgress ? (
                      <Link
                        to={`/orders/${order.id}`}
                        className={styles.secondaryBtn}
                      >
                        Check Status
                      </Link>
                    ) : (
                      <Link
                        to={`/orders/${order.id}`}
                        className={styles.secondaryBtn}
                      >
                        View
                      </Link>
                    )}
                    {(order.status === 'EXPIRED' || windowElapsedUnpaid) &&
                    order.event.status === 'PUBLISHED' ? (
                      <Link
                        to={`/events/${order.event.id}/checkout`}
                        className={styles.secondaryBtn}
                      >
                        New Checkout
                      </Link>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>

          {meta && meta.total > meta.limit ? (
            <div className={styles.pagination}>
              <span className={styles.helperText}>
                Page {meta.page} of {totalPages} ({meta.total} total)
              </span>
              <div className={styles.paginationActions}>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </button>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                </button>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}
