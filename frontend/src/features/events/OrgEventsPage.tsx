import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { parseApiError } from '../../api/api-errors';
import { AuthBanner } from '../auth/components/AuthBanner';
import { fetchOrganizationDetails } from '../org-dashboard/organizations.api';
import { fetchOrgEvents } from './events.api';
import {
  EVENT_CATEGORY_LABELS,
  EVENT_STATUS_LABELS,
  formatEventDateTime,
} from './events.formatters';
import styles from './Events.module.css';
import type { EventStatus } from './events.types';

const STATUS_TABS: Array<{ label: string; value: EventStatus | '' }> = [
  { label: 'All Events', value: '' },
  { label: 'Draft', value: 'DRAFT' },
  { label: 'Published', value: 'PUBLISHED' },
  { label: 'Cancelled', value: 'CANCELLED' },
];

export function OrgEventsPage() {
  const { organizationId = '' } = useParams();
  const [statusFilter, setStatusFilter] = useState<EventStatus | ''>('');
  const [page, setPage] = useState(1);

  const orgQuery = useQuery({
    queryKey: ['organizations', 'detail', organizationId],
    queryFn: () => fetchOrganizationDetails(organizationId),
    enabled: Boolean(organizationId),
    retry: false,
  });

  const eventsQuery = useQuery({
    queryKey: ['organizations', organizationId, 'events', statusFilter, page],
    queryFn: () =>
      fetchOrgEvents(organizationId, {
        status: statusFilter || undefined,
        page,
        limit: 20,
      }),
    enabled: Boolean(organizationId) && orgQuery.isSuccess,
    retry: false,
  });

  if (orgQuery.isLoading) {
    return <div className={styles.card}>Loading organization events…</div>;
  }

  if (orgQuery.isError) {
    return (
      <section className={styles.page}>
        <Link to="/organizations" className={styles.backLink}>
          ← Back to Organizations
        </Link>
        <AuthBanner
          tone="error"
          title="Organization Unavailable"
          message={parseApiError(orgQuery.error).message}
        />
      </section>
    );
  }

  const org = orgQuery.data;
  if (!org) {
    return null;
  }

  const events = eventsQuery.data?.items ?? [];
  const meta = eventsQuery.data?.meta;
  const totalPages = meta ? Math.max(1, Math.ceil(meta.total / meta.limit)) : 1;
  const isSuspended = org.status === 'SUSPENDED';

  return (
    <section className={styles.page}>
      <div className={styles.headerRow}>
        <div>
          <Link to={`/organizations/${org.id}`} className={styles.backLink}>
            ← Back to {org.name}
          </Link>
          <span className={styles.kicker} style={{ display: 'block', marginTop: '0.5rem' }}>
            ORGANIZATION EVENTS
          </span>
          <h1 className={styles.title}>{org.name} Events</h1>
          <p className={styles.subtitle}>
            Create draft events, configure ticket tiers, publish schedules, or
            cancel active events.
          </p>
        </div>

        <div className={styles.headerActions}>
          {isSuspended ? (
            <button type="button" disabled className={styles.primaryBtn}>
              + Create Event
            </button>
          ) : (
            <Link
              to={`/organizations/${org.id}/events/new`}
              className={styles.primaryBtn}
            >
              + Create Event
            </Link>
          )}
        </div>
      </div>

      {isSuspended ? (
        <AuthBanner
          tone="warning"
          title="Organization Suspended"
          message="Creating, editing, and publishing events are disabled while suspended. Existing published events can still be cancelled."
        />
      ) : null}

      <div
        className={styles.categoryBar}
        role="group"
        aria-label="Filter events by status"
      >
        {STATUS_TABS.map((tab) => (
          <button
            key={tab.label}
            type="button"
            onClick={() => {
              setStatusFilter(tab.value);
              setPage(1);
            }}
            className={`${styles.categoryChip} ${
              statusFilter === tab.value ? styles.categoryChipActive : ''
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {eventsQuery.isError ? (
        <AuthBanner
          tone="error"
          message={parseApiError(eventsQuery.error).message}
        />
      ) : eventsQuery.isLoading ? (
        <div className={styles.card}>Loading events…</div>
      ) : events.length === 0 ? (
        <div className={styles.card}>
          <h2 className={styles.sectionTitle}>No Events Yet</h2>
          <p className={styles.muted}>
            {statusFilter
              ? `No events with status ${EVENT_STATUS_LABELS[statusFilter]} found.`
              : 'Create your first draft event to configure ticket tiers and publish it to Eventora.'}
          </p>
        </div>
      ) : (
        <div className={styles.card}>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Category</th>
                  <th>Schedule</th>
                  <th>Capacity</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {events.map((ev) => (
                  <tr key={ev.id}>
                    <td>
                      <strong>{ev.title}</strong>
                      <div className={styles.helperText}>{ev.venue}</div>
                    </td>
                    <td>{EVENT_CATEGORY_LABELS[ev.category] ?? ev.category}</td>
                    <td className={styles.mono}>
                      {formatEventDateTime(ev.startTime)}
                    </td>
                    <td className={styles.mono}>{ev.capacity}</td>
                    <td>
                      <span
                        className={
                          ev.status === 'PUBLISHED'
                            ? styles.badgePublished
                            : ev.status === 'CANCELLED'
                              ? styles.badgeCancelled
                              : styles.badgeDraft
                        }
                      >
                        {ev.status}
                      </span>
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                        <Link
                          to={`/organizations/${org.id}/events/${ev.id}`}
                          className={styles.smallBtn}
                        >
                          Manage
                        </Link>
                        <Link
                          to={`/organizations/${org.id}/events/${ev.id}/orders`}
                          className={styles.smallBtn}
                        >
                          Orders
                        </Link>
                        <Link
                          to={`/organizations/${org.id}/events/${ev.id}/scanners`}
                          className={styles.smallBtn}
                        >
                          Scanners
                        </Link>
                        <Link
                          to={`/organizations/${org.id}/events/${ev.id}/reports`}
                          className={styles.smallBtn}
                        >
                          Reports
                        </Link>
                        {ev.status === 'PUBLISHED' ? (
                          <Link
                            to={`/events/${ev.id}`}
                            className={styles.smallBtn}
                          >
                            Public View
                          </Link>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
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
        </div>
      )}
    </section>
  );
}
