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
import {
  formatEventDateTime,
  formatPricePkr,
} from '../events/events.formatters';
import { statusBadgeClass } from '../orders/order-status-badge';
import afterhours from '../../styles/Afterhours.module.css';
import styles from './EventOperations.module.css';
import { EventOperationsLoading } from './EventOperationsLoading';
import queueStyles from './ReviewQueue.module.css';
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
    <article
      className={queueStyles.reviewCard}
      aria-labelledby={`review-order-${order.id}`}
      aria-busy={Boolean(busyAction)}
    >
      <div className={queueStyles.cardHeader}>
        <div className={queueStyles.orderHeading}>
          <span className={queueStyles.reason}>
            {order.reviewReason
              ? formatReviewReason(order.reviewReason)
              : 'Under Review'}
          </span>
          <h2 id={`review-order-${order.id}`} className={styles.sectionTitle}>
            {order.event.title}
          </h2>
          <p className={queueStyles.reference}>
            <span className={styles.srOnly}>Order reference: </span>
            {order.id}
          </p>
        </div>
        <span
          className={`${styles.statusBadge} ${statusBadgeClass(order.status)}`}
        >
          {formatOrderStatus(order.status)}
        </span>
      </div>

      {errorMsg ? (
        <div id={`review-error-${order.id}`}>
          <AuthBanner tone="error" message={errorMsg} />
        </div>
      ) : null}

      <dl className={queueStyles.dl}>
        <div className={queueStyles.dlRow}>
          <dt className={styles.muted}>Purchaser</dt>
          <dd>
            <strong>{order.purchaser.name}</strong>
          </dd>
        </div>
        <div className={queueStyles.dlRow}>
          <dt className={styles.muted}>Tickets</dt>
          <dd>
            {order.ticketType.name} × {order.quantity} (
            {formatPricePkr(order.totalAmountPaisa)})
          </dd>
        </div>
        <div className={queueStyles.dlRow}>
          <dt className={styles.muted}>Payment status</dt>
          <dd className={styles.mono}>
            {order.payment
              ? `${formatPaymentStatus(order.payment.status)} · ${order.payment.merchantReference}`
              : 'No payment record'}
          </dd>
        </div>
        {order.reviewRequiredAt ? (
          <div className={queueStyles.dlRow}>
            <dt className={styles.muted}>Flagged for review</dt>
            <dd className={styles.mono}>
              {formatEventDateTime(order.reviewRequiredAt)}
            </dd>
          </div>
        ) : null}
      </dl>

      {order.status === 'REVIEW_REQUIRED' ? (
        <section
          className={queueStyles.actionsPanel}
          aria-label="Order review actions"
        >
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
            <div className={queueStyles.resolutionActions}>
              <p className={queueStyles.actionLabel}>
                Ticket &amp; refund actions
              </p>
              <div className={queueStyles.buttonRow}>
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
                  className={`${styles.secondaryBtn} ${queueStyles.refundBtn}`}
                >
                  {busyAction === 'start-refund'
                    ? 'Starting…'
                    : 'Start Manual Refund'}
                </button>
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      {order.status === 'REFUND_PENDING' ? (
        <div className={queueStyles.refundPanel}>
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
              className={queueStyles.form}
              aria-labelledby={`refund-title-${order.id}`}
              aria-describedby={
                errorMsg ? `review-error-${order.id}` : undefined
              }
              noValidate
            >
              <div className={queueStyles.formHeading}>
                <h3
                  id={`refund-title-${order.id}`}
                  className={queueStyles.formTitle}
                >
                  Refund completion
                </h3>
                <p className={styles.helperText}>
                  Record the external refund reference and optional note.
                </p>
              </div>
              <div className={queueStyles.field}>
                <label
                  htmlFor={`refund-ref-${order.id}`}
                  className={queueStyles.labelText}
                >
                  External refund reference *
                </label>
                <input
                  id={`refund-ref-${order.id}`}
                  type="text"
                  aria-required="true"
                  aria-describedby={`refund-ref-help-${order.id}`}
                  maxLength={100}
                  placeholder="BANK-REF-123456"
                  value={refundReference}
                  onChange={(e) => setRefundReference(e.target.value)}
                  disabled={Boolean(busyAction)}
                  className={queueStyles.input}
                />
                <p
                  id={`refund-ref-help-${order.id}`}
                  className={styles.helperText}
                >
                  Required, 1–100 characters.
                </p>
              </div>
              <div className={queueStyles.field}>
                <label
                  htmlFor={`refund-note-${order.id}`}
                  className={queueStyles.labelText}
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
                  className={queueStyles.input}
                />
              </div>
              <div className={queueStyles.buttonRow}>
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
    return (
      <section
        className={`${afterhours.theme} ${styles.page} ${queueStyles.queue}`}
      >
        <EventOperationsLoading message="Loading organization review queue…" />
      </section>
    );
  }

  if (orgQuery.isError || !orgQuery.data) {
    return (
      <section
        className={`${afterhours.theme} ${styles.page} ${queueStyles.queue}`}
      >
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
    <section
      className={`${afterhours.theme} ${styles.page} ${queueStyles.queue}`}
      aria-labelledby="review-queue-title"
    >
      <header className={styles.hero}>
        <div>
          <Link to={`/organizations/${org.id}`} className={styles.backLink}>
            ← Back to {org.name}
          </Link>
          <span className={styles.kicker}>
            PAYMENT REVIEW &amp; MANUAL REFUNDS
          </span>
          <h1 id="review-queue-title" className={styles.title}>
            {org.name} — Needs Review
          </h1>
          <p className={styles.subtitle}>
            Resolve flagged payments by re-checking provider status, issuing
            tickets when eligible, or tracking manual external refunds.
          </p>
        </div>

        <div className={styles.headerActions}>
          <Link
            to={`/organizations/${org.id}/events`}
            className={styles.primaryBtn}
          >
            Manage Events
          </Link>
        </div>
      </header>

      {bannerMsg ? <AuthBanner tone="success" message={bannerMsg} /> : null}

      <div className={styles.filterPanel}>
        <span className={styles.filterLabel}>Queue status</span>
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
      </div>

      {reviewQuery.isError ? (
        <AuthBanner
          tone="error"
          message={parseApiError(reviewQuery.error).message}
        />
      ) : reviewQuery.isLoading ? (
        <EventOperationsLoading message="Loading orders requiring review…" />
      ) : orders.length === 0 ? (
        <div className={`${styles.card} ${styles.stateCard}`} role="status">
          <span className={styles.stateMark} aria-hidden="true">
            ◇
          </span>
          <h2 className={styles.sectionTitle}>Queue Clear</h2>
          <p className={styles.muted}>
            No orders currently require organizer review or refund resolution.
          </p>
        </div>
      ) : (
        <>
          <div className={queueStyles.queueList}>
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
            <nav className={styles.pagination} aria-label="Review queue pages">
              <span className={styles.helperText} role="status">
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
            </nav>
          ) : null}
        </>
      )}
    </section>
  );
}
