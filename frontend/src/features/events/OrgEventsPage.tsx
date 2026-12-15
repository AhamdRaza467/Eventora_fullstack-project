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
import { PublicEventMedia } from './PublicEventMedia';
import { OrganizationLoading } from '../org-dashboard/OrganizationLoading';
import afterhours from '../../styles/Afterhours.module.css';
import styles from './OrganizerEvents.module.css';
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
    return (
      <section className={`${afterhours.theme} ${styles.page}`}>
        <OrganizationLoading message="Loading organization events…" />
      </section>
    );
  }

  if (orgQuery.isError) {
    return (
      <section className={`${afterhours.theme} ${styles.page}`}>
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
    <section className={`${afterhours.theme} ${styles.page}`}>
      <header className={`${styles.headerRow} ${styles.pageHeading}`}>
        <div>
          <Link to={`/organizations/${org.id}`} className={styles.backLink}>
            ← Back to {org.name}
          </Link>
          <span className={styles.kicker}>ORGANIZATION EVENTS</span>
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
      </header>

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
            aria-pressed={statusFilter === tab.value}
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
        <OrganizationLoading message="Loading events…" />
      ) : events.length === 0 ? (
        <div className={`${styles.card} ${styles.emptyState}`}>
          <span className={styles.stateMark} aria-hidden="true">
            ✳
          </span>
          <h2 className={styles.sectionTitle}>No Events Yet</h2>
          <p className={styles.muted}>
            {statusFilter
              ? `No events with status ${EVENT_STATUS_LABELS[statusFilter]} found.`
              : 'Create your first draft event to configure ticket tiers and publish it to Eventora.'}
          </p>
        </div>
      ) : (
        <div className={`${styles.card} ${styles.tableCard}`}>
          <div className={styles.tableWrap}>
            <table className={styles.table} role="table">
              <caption className={styles.srOnly}>Organization events</caption>
              <thead role="rowgroup">
                <tr role="row">
                  <th scope="col" role="columnheader">
                    Title
                  </th>
                  <th scope="col" role="columnheader">
                    Category
                  </th>
                  <th scope="col" role="columnheader">
                    Schedule
                  </th>
                  <th scope="col" role="columnheader">
                    Capacity
                  </th>
                  <th scope="col" role="columnheader">
                    Status
                  </th>
                  <th scope="col" role="columnheader">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {events.map((ev) => (
                  <tr key={ev.id} role="row">
                    <td role="cell" data-label="Title">
                      <div className={styles.eventIdentity}>
                        <div
                          className={styles.eventThumbnail}
                          aria-hidden="true"
                        >
                          <PublicEventMedia
                            imageUrl={ev.coverImageUrl}
                            title={ev.title}
                            category={ev.category}
                          />
                        </div>
                        <div>
                          <strong>{ev.title}</strong>
                          <div className={styles.helperText}>{ev.venue}</div>
                        </div>
                      </div>
                    </td>
                    <td role="cell" data-label="Category">
                      {EVENT_CATEGORY_LABELS[ev.category] ?? ev.category}
                    </td>
                    <td
                      className={styles.mono}
                      role="cell"
                      data-label="Schedule"
                    >
                      {formatEventDateTime(ev.startTime)}
                    </td>
                    <td
                      className={styles.mono}
                      role="cell"
                      data-label="Capacity"
                    >
                      {ev.capacity}
                    </td>
                    <td role="cell" data-label="Status">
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
                    <td role="cell" data-label="Actions">
                      <div className={styles.rowActions}>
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
