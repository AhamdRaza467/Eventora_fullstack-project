import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { parseApiError } from '../../api/api-errors';
import {
  formatOrderStatus,
  formatPaymentStatus,
  formatReviewReason,
} from '../../utils/status-labels';
import { AuthBanner } from '../auth/components/AuthBanner';
import { formatEventDateTime, formatPricePkr } from '../events/events.formatters';
import { statusBadgeClass } from '../orders/order-status-badge';
import styles from '../orders/Orders.module.css';
import {
  fetchOrgNeedsReviewOrders,
  issueOrgReviewTickets,
  markOrgOrderRefunded,
  recheckOrgOrderPayment,
  startOrgManualRefund,
} from './org-orders.api';
import type { OrgOrderView } from './org-orders.types';
import { fetchOrganizationDetails } from './organizations.api';

type ReviewStatusFilter = '' | 'REVIEW_REQUIRED' | 'REFUND_PENDING';

function ReviewOrderCard({
  organizationId,
  order,
  onMutated,
}: {
  organizationId: string;
  order: OrgOrderView;
  onMutated: (msg: string) => void;
}) {
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showRefundForm, setShowRefundForm] = useState(false);
  const [refundReference, setRefundReference] = useState('');
  const [refundNote, setRefundNote] = useState('');

  async function runAction(
    label: string,
    fn: () => Promise<OrgOrderView>,
    successMsg: string,
  ) {
    setErrorMsg(null);
    setBusyAction(label);
    try {
      await fn();
      onMutated(successMsg);
    } catch (error) {
      setErrorMsg(parseApiError(error).message);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCompleteRefund(e: FormEvent) {
    e.preventDefault();
    const trimmedRef = refundReference.trim();
    if (!trimmedRef) {
      setErrorMsg('Refund reference is required (1–100 characters).');
      return;
    }
    await runAction(
      'mark-refunded',
      () =>
        markOrgOrderRefunded(organizationId, order.id, {
          refundReference: trimmedRef,
          note: refundNote.trim() || null,
        }),
      `Marked order ${order.id} as REFUNDED (${trimmedRef}).`,
    );
  }

  const canResolveSuccess =
    order.status === 'REVIEW_REQUIRED' &&
    order.payment?.status === 'SUCCESSFUL';

  return (
    <article className={styles.card}>
      <div className={styles.headerRow}>
        <div>
          <span className={styles.kicker}>
            {order.reviewReason
              ? formatReviewReason(order.reviewReason)
              : 'Under Review'}
          </span>
          <h2 className={styles.sectionTitle}>{order.event.title}</h2>
          <p className={styles.mono}>{order.id}</p>
        </div>
        <span className={statusBadgeClass(order.status)}>
          {formatOrderStatus(order.status)}
        </span>
      </div>

      {errorMsg ? <AuthBanner tone="error" message={errorMsg} /> : null}

      <dl className={styles.dl}>
        <div className={styles.dlRow}>
          <dt className={styles.muted}>Purchaser</dt>
          <dd>
            <strong>{order.purchaser.name}</strong>
          </dd>
        </div>
        <div className={styles.dlRow}>
          <dt className={styles.muted}>Tickets</dt>
          <dd>
            {order.ticketType.name} × {order.quantity} (
            {formatPricePkr(order.totalAmountPaisa)})
          </dd>
        </div>
        <div className={styles.dlRow}>
          <dt className={styles.muted}>Payment status</dt>
          <dd className={styles.mono}>
            {order.payment
              ? `${formatPaymentStatus(order.payment.status)} · ${order.payment.merchantReference}`
              : 'No payment record'}
          </dd>
        </div>
        {order.reviewRequiredAt ? (
          <div className={styles.dlRow}>
            <dt className={styles.muted}>Flagged for review</dt>
            <dd className={styles.mono}>
              {formatEventDateTime(order.reviewRequiredAt)}
            </dd>
          </div>
        ) : null}
      </dl>

      {order.status === 'REVIEW_REQUIRED' ? (
        <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            disabled={Boolean(busyAction)}
            onClick={() =>
              void runAction(
                'recheck',
                () => recheckOrgOrderPayment(organizationId, order.id),
                `Re-checked provider status for order ${order.id}.`,
              )
            }
            className={styles.secondaryBtn}
          >
            {busyAction === 'recheck' ? 'Checking…' : 'Re-check Payment'}
          </button>

          {canResolveSuccess ? (
            <>
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() =>
                  void runAction(
                    'issue',
                    () => issueOrgReviewTickets(organizationId, order.id),
                    `Issued tickets and completed order ${order.id}.`,
                  )
                }
                className={styles.primaryBtn}
              >
                {busyAction === 'issue' ? 'Issuing…' : 'Issue Tickets'}
              </button>
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() =>
                  void runAction(
                    'start-refund',
                    () => startOrgManualRefund(organizationId, order.id),
                    `Moved order ${order.id} to REFUND_PENDING. Send refund externally, then mark refunded.`,
                  )
                }
                className={styles.secondaryBtn}
              >
                {busyAction === 'start-refund'
                  ? 'Starting…'
                  : 'Start Manual Refund'}
              </button>
            </>
          ) : null}
        </div>
      ) : null}

      {order.status === 'REFUND_PENDING' ? (
        <div>
          {!showRefundForm ? (
            <button
              type="button"
              onClick={() => setShowRefundForm(true)}
              className={styles.primaryBtn}
            >
              Mark Refund Completed
            </button>
          ) : (
            <form
              onSubmit={(e) => void handleCompleteRefund(e)}
              className={styles.form}
              style={{
                borderTop: '1px solid var(--outline-variant)',
                paddingTop: '0.9rem',
              }}
              noValidate
            >
              <div className={styles.field}>
                <label
                  htmlFor={`refund-ref-${order.id}`}
                  className={styles.labelText}
                >
                  External refund reference *
                </label>
                <input
                  id={`refund-ref-${order.id}`}
                  type="text"
                  maxLength={100}
                  placeholder="BANK-REF-123456"
                  value={refundReference}
                  onChange={(e) => setRefundReference(e.target.value)}
                  disabled={Boolean(busyAction)}
                  className={styles.input}
                />
              </div>
              <div className={styles.field}>
                <label
                  htmlFor={`refund-note-${order.id}`}
                  className={styles.labelText}
                >
                  Note (optional)
                </label>
                <input
                  id={`refund-note-${order.id}`}
                  type="text"
                  maxLength={500}
                  placeholder="Manual transfer completed"
                  value={refundNote}
                  onChange={(e) => setRefundNote(e.target.value)}
                  disabled={Boolean(busyAction)}
                  className={styles.input}
                />
              </div>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <button
                  type="submit"
                  disabled={Boolean(busyAction)}
                  className={styles.primaryBtn}
                >
                  {busyAction === 'mark-refunded'
                    ? 'Saving…'
                    : 'Confirm Refunded'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowRefundForm(false)}
                  className={styles.secondaryBtn}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </div>
      ) : null}
    </article>
  );
}

export function OrgNeedsReviewPage() {
  const { organizationId = '' } = useParams();
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<ReviewStatusFilter>('');
  const [page, setPage] = useState(1);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);

  const orgQuery = useQuery({
    queryKey: ['organizations', 'detail', organizationId],
    queryFn: () => fetchOrganizationDetails(organizationId),
    enabled: Boolean(organizationId),
    retry: false,
  });

  const reviewQuery = useQuery({
    queryKey: [
      'organizations',
      organizationId,
      'needs-review',
      statusFilter,
      page,
    ],
    queryFn: () =>
      fetchOrgNeedsReviewOrders(organizationId, {
        status: statusFilter || undefined,
        page,
        limit: 20,
      }),
    enabled: Boolean(organizationId) && orgQuery.isSuccess,
    retry: false,
  });

  async function handleMutated(msg: string) {
    setBannerMsg(msg);
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: ['organizations', organizationId, 'needs-review'],
      }),
      queryClient.invalidateQueries({
        queryKey: ['organizations', organizationId, 'events'],
      }),
    ]);
  }

  if (orgQuery.isLoading) {
    return <div className={styles.card}>Loading organization review queue…</div>;
  }

  if (orgQuery.isError || !orgQuery.data) {
    return (
      <section className={styles.page}>
        <Link to="/organizations" className={styles.backLink}>
          ← Back to Organizations
        </Link>
        <AuthBanner
          tone="error"
          message={
            orgQuery.error
              ? parseApiError(orgQuery.error).message
              : 'Organization not found.'
          }
        />
      </section>
    );
  }

  const org = orgQuery.data;
  const orders = reviewQuery.data?.items ?? [];
  const meta = reviewQuery.data?.meta;
  const totalPages = meta ? Math.max(1, Math.ceil(meta.total / meta.limit)) : 1;

  return (
    <section className={styles.page}>
      <div className={styles.headerRow}>
        <div>
          <Link to={`/organizations/${org.id}`} className={styles.backLink}>
            ← Back to {org.name}
          </Link>
          <span
            className={styles.kicker}
            style={{ display: 'block', marginTop: '0.5rem' }}
          >
            PAYMENT REVIEW &amp; MANUAL REFUNDS
          </span>
          <h1 className={styles.title}>{org.name} — Needs Review</h1>
          <p className={styles.subtitle}>
            Resolve flagged payments by re-checking provider status, issuing
            tickets when eligible, or tracking manual external refunds.
          </p>
        </div>

        <Link
          to={`/organizations/${org.id}/events`}
          className={styles.secondaryBtn}
        >
          Manage Events
        </Link>
      </div>

      {bannerMsg ? <AuthBanner tone="success" message={bannerMsg} /> : null}

      <div
        className={styles.filterRow}
        role="group"
        aria-label="Filter needs-review orders"
      >
        {(
          [
            { label: 'Needs Review & Refund Pending', value: '' },
            { label: 'Review Required', value: 'REVIEW_REQUIRED' },
            { label: 'Refund Pending', value: 'REFUND_PENDING' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.label}
            type="button"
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

      {reviewQuery.isError ? (
        <AuthBanner
          tone="error"
          message={parseApiError(reviewQuery.error).message}
        />
      ) : reviewQuery.isLoading ? (
        <div className={styles.card}>Loading orders requiring review…</div>
      ) : orders.length === 0 ? (
        <div className={styles.card}>
          <h2 className={styles.sectionTitle}>Queue Clear</h2>
          <p className={styles.muted}>
            No orders currently require organizer review or refund resolution.
          </p>
        </div>
      ) : (
        <>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            {orders.map((order) => (
              <ReviewOrderCard
                key={order.id}
                organizationId={org.id}
                order={order}
                onMutated={(msg) => void handleMutated(msg)}
              />
            ))}
          </div>

          {meta && meta.total > meta.limit ? (
            <div className={styles.pagination}>
              <span className={styles.helperText}>
                Page {meta.page} of {totalPages} ({meta.total} total)
              </span>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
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
        </>
      )}
    </section>
  );
}
