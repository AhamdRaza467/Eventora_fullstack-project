import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { parseApiError } from '../../api/api-errors';
import {
  formatConversationStatus,
  formatOrderStatus,
  formatPaymentStatus,
} from '../../utils/status-labels';
import { AuthBanner } from '../auth/components/AuthBanner';
import { formatEventDateTime, formatPricePkr } from '../events/events.formatters';
import { fetchOrganizationDetails } from '../org-dashboard/organizations.api';
import orderStyles from '../orders/Orders.module.css';
import { fetchOrgSupportInbox } from './support.api';
import type { ConversationStatus } from './support.types';

const STATUS_TABS: Array<{ label: string; value: ConversationStatus | '' }> = [
  { label: 'All', value: '' },
  { label: 'Open', value: 'OPEN' },
  { label: 'In Progress', value: 'IN_PROGRESS' },
  { label: 'Resolved', value: 'RESOLVED' },
];

function badgeForStatus(status: ConversationStatus): string {
  if (status === 'RESOLVED') return orderStyles.badgePaid;
  if (status === 'IN_PROGRESS') return orderStyles.badgePending;
  return orderStyles.badgeReview;
}

export function OrgSupportInboxPage() {
  const { organizationId = '' } = useParams();
  const [statusFilter, setStatusFilter] = useState<ConversationStatus | ''>('');
  const [page, setPage] = useState(1);

  const orgQuery = useQuery({
    queryKey: ['organizations', 'detail', organizationId],
    queryFn: () => fetchOrganizationDetails(organizationId),
    enabled: Boolean(organizationId),
    retry: false,
  });

  const inboxQuery = useQuery({
    queryKey: ['support', 'org-inbox', organizationId, statusFilter, page],
    queryFn: () =>
      fetchOrgSupportInbox(organizationId, {
        status: statusFilter || undefined,
        page,
        limit: 20,
      }),
    enabled: Boolean(organizationId) && orgQuery.isSuccess,
    retry: false,
  });

  if (orgQuery.isLoading) {
    return <div className={orderStyles.card}>Loading support inbox…</div>;
  }

  if (orgQuery.isError || !orgQuery.data) {
    return (
      <section className={orderStyles.page}>
        <Link to="/organizations" className={orderStyles.backLink}>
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
  const threads = inboxQuery.data?.items ?? [];
  const meta = inboxQuery.data?.meta;
  const totalPages = meta ? Math.max(1, Math.ceil(meta.total / meta.limit)) : 1;

  return (
    <section className={orderStyles.page}>
      <div className={orderStyles.headerRow}>
        <div>
          <Link to={`/organizations/${org.id}`} className={orderStyles.backLink}>
            ← Back to {org.name}
          </Link>
          <span
            className={orderStyles.kicker}
            style={{ display: 'block', marginTop: '0.5rem' }}
          >
            ORGANIZATION SUPPORT INBOX
          </span>
          <h1 className={orderStyles.title}>{org.name} — Support</h1>
          <p className={orderStyles.subtitle}>
            Customer messages sorted by latest activity. Support remains active
            even if an organization is suspended.
          </p>
        </div>
      </div>

      <div className={orderStyles.filterRow} role="group" aria-label="Filter support threads by status">
        {STATUS_TABS.map((tab) => (
          <button
            key={tab.label}
            type="button"
            onClick={() => {
              setStatusFilter(tab.value);
              setPage(1);
            }}
            className={`${orderStyles.chip} ${
              statusFilter === tab.value ? orderStyles.chipActive : ''
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {inboxQuery.isError ? (
        <AuthBanner
          tone="error"
          message={parseApiError(inboxQuery.error).message}
        />
      ) : inboxQuery.isLoading ? (
        <div className={orderStyles.card}>Loading inbox conversations…</div>
      ) : threads.length === 0 ? (
        <div className={orderStyles.card}>
          <h2 className={orderStyles.sectionTitle}>Inbox Empty</h2>
          <p className={orderStyles.muted}>
            No customer support conversations match this filter right now.
          </p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {threads.map((conv) => (
            <article key={conv.id} className={orderStyles.card}>
              <div className={orderStyles.headerRow}>
                <div>
                  <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                    <h2 className={orderStyles.sectionTitle}>
                      {conv.customer.name}
                    </h2>
                    {conv.unread ? (
                      <span className={orderStyles.badgePending}>UNREAD</span>
                    ) : null}
                  </div>
                  <p className={orderStyles.helperText}>
                    {conv.order
                      ? `Order ${conv.order.id.slice(0, 8)}… · ${formatOrderStatus(conv.order.status)} · ${formatPricePkr(conv.order.amountPaisa)} · Payment: ${formatPaymentStatus(conv.order.paymentStatus)}`
                      : 'General inquiry (no linked order)'}{' '}
                    · Updated {formatEventDateTime(conv.lastMessageAt)}
                  </p>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap' }}>
                  <span className={badgeForStatus(conv.status)}>
                    {formatConversationStatus(conv.status)}
                  </span>
                  <Link
                    to={`/organizations/${org.id}/support/${conv.id}`}
                    className={orderStyles.primaryBtn}
                  >
                    Open Thread →
                  </Link>
                </div>
              </div>
            </article>
          ))}

          {meta && meta.total > meta.limit ? (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className={orderStyles.helperText}>
                Page {meta.page} of {totalPages} ({meta.total} conversations)
              </span>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button
                  type="button"
                  className={orderStyles.secondaryBtn}
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </button>
                <button
                  type="button"
                  className={orderStyles.secondaryBtn}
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
