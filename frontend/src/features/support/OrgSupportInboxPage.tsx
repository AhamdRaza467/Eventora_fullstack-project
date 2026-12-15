import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { parseApiError } from '../../api/api-errors';
import { AuthBanner } from '../auth/components/AuthBanner';
import { fetchOrganizationDetails } from '../org-dashboard/organizations.api';
import afterhours from '../../styles/Afterhours.module.css';
import { OrganizationLoading } from '../org-dashboard/OrganizationLoading';
import styles from './Support.module.css';
import { fetchOrgSupportInbox } from './support.api';
import type { ConversationStatus } from './support.types';
import { SupportThreadList } from './SupportInbox';

const STATUS_TABS: Array<{ label: string; value: ConversationStatus | '' }> = [
  { label: 'All', value: '' },
  { label: 'Open', value: 'OPEN' },
  { label: 'In Progress', value: 'IN_PROGRESS' },
  { label: 'Resolved', value: 'RESOLVED' },
];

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
    return (
      <section className={`${afterhours.theme} ${styles.page}`}>
        <OrganizationLoading message="Loading support inbox…" />
      </section>
    );
  }

  if (orgQuery.isError || !orgQuery.data) {
    return (
      <section className={`${afterhours.theme} ${styles.page}`}>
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
  const threads = inboxQuery.data?.items ?? [];
  const meta = inboxQuery.data?.meta;
  const totalPages = meta ? Math.max(1, Math.ceil(meta.total / meta.limit)) : 1;

  return (
    <section className={`${afterhours.theme} ${styles.page}`}>
      <header className={`${styles.headerRow} ${styles.pageHeading}`}>
        <div>
          <Link to={`/organizations/${org.id}`} className={styles.backLink}>
            ← Back to {org.name}
          </Link>
          <span className={styles.kicker}>ORGANIZATION SUPPORT INBOX</span>
          <h1 className={styles.title}>{org.name} — Support</h1>
          <p className={styles.subtitle}>
            Customer messages sorted by latest activity. Support remains active
            even if an organization is suspended.
          </p>
        </div>
      </header>
      <div className={styles.workspace}>
        <section
          className={styles.inboxPane}
          aria-label="Organization support inbox"
        >
          <h2 className={styles.sectionTitle}>Inbox</h2>
          <div
            className={styles.filterRow}
            role="group"
            aria-label="Filter support threads by status"
          >
            {STATUS_TABS.map((tab) => (
              <button
                key={tab.label}
                type="button"
                aria-pressed={statusFilter === tab.value}
                onClick={() => {
                  setStatusFilter(tab.value);
                  setPage(1);
                }}
                className={`${styles.chip} ${statusFilter === tab.value ? styles.chipActive : ''}`}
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
            <OrganizationLoading message="Loading inbox conversations…" />
          ) : threads.length === 0 ? (
            <div>
              <h2 className={styles.sectionTitle}>Inbox Empty</h2>
              <p className={styles.muted}>
                No customer support conversations match this filter right now.
              </p>
            </div>
          ) : (
            <>
              <SupportThreadList
                threads={threads}
                view="organization"
                organizationId={org.id}
              />
              {meta && meta.total > meta.limit ? (
                <div className={styles.pagination}>
                  <span className={styles.helperText}>
                    Page {meta.page} of {totalPages} ({meta.total}{' '}
                    conversations)
                  </span>
                  <div className={styles.headerActions}>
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
                      onClick={() =>
                        setPage((p) => Math.min(totalPages, p + 1))
                      }
                    >
                      Next
                    </button>
                  </div>
                </div>
              ) : null}
            </>
          )}
        </section>
        <section
          className={styles.requestPlaceholder}
          aria-label="Conversation workspace"
        >
          <span className={styles.kicker}>SUPPORT WORKSPACE</span>
          <h2 className={styles.sectionTitle}>Select a conversation</h2>
          <p>
            Open a thread from the inbox to read the message history, reply to
            the customer, and use the existing conversation actions.
          </p>
        </section>
      </div>
    </section>
  );
}
