import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { parseApiError } from '../../api/api-errors';
import { formatScannerAssignmentStatus } from '../../utils/status-labels';
import { AuthBanner } from '../auth/components/AuthBanner';
import { fetchOrgEventDetails } from '../events/events.api';
import { formatEventDateTime } from '../events/events.formatters';
import { fetchOrganizationDetails } from '../org-dashboard/organizations.api';
import afterhours from '../../styles/Afterhours.module.css';
import { OrganizationLoading } from '../org-dashboard/OrganizationLoading';
import styles from './Scanner.module.css';
import {
  assignEventScanner,
  fetchEventScanners,
  revokeEventScanner,
} from './checkin.api';

export function EventScannersPage() {
  const { organizationId = '', eventId = '' } = useParams();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [emailInput, setEmailInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'error';
    message: string;
  } | null>(null);

  const orgQuery = useQuery({
    queryKey: ['organizations', 'detail', organizationId],
    queryFn: () => fetchOrganizationDetails(organizationId),
    enabled: Boolean(organizationId),
    retry: false,
  });

  const eventQuery = useQuery({
    queryKey: ['organizations', organizationId, 'events', eventId],
    queryFn: () => fetchOrgEventDetails(organizationId, eventId),
    enabled: Boolean(organizationId) && Boolean(eventId),
    retry: false,
  });

  const scannersQuery = useQuery({
    queryKey: ['organizations', organizationId, 'events', eventId, 'scanners', page],
    queryFn: () => fetchEventScanners(organizationId, eventId, { page, limit: 20 }),
    enabled: Boolean(organizationId) && Boolean(eventId) && eventQuery.isSuccess,
    retry: false,
  });

  const isSuspended = orgQuery.data?.status === 'SUSPENDED';

  async function handleAssign(e: FormEvent) {
    e.preventDefault();
    const trimmed = emailInput.trim().toLowerCase();
    if (!trimmed || submitting || isSuspended) return;
    setFeedback(null);
    setSubmitting(true);
    try {
      const assigned = await assignEventScanner(organizationId, eventId, trimmed);
      setEmailInput('');
      setPage(1);
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ['organizations', organizationId, 'events', eventId, 'scanners'],
        }),
        queryClient.invalidateQueries({ queryKey: ['scanner'] }),
      ]);
      setFeedback({
        tone: 'success',
        message: `${assigned.user.name} (${assigned.user.email}) is now assigned as an active scanner.`,
      });
    } catch (error) {
      setFeedback({ tone: 'error', message: parseApiError(error).message });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRevoke(assignmentId: string, scannerEmail: string) {
    if (revokingId || isSuspended) return;
    setFeedback(null);
    setRevokingId(assignmentId);
    try {
      await revokeEventScanner(organizationId, eventId, assignmentId);
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ['organizations', organizationId, 'events', eventId, 'scanners'],
        }),
        queryClient.invalidateQueries({ queryKey: ['scanner'] }),
      ]);
      setFeedback({
        tone: 'success',
        message: `Revoked scanner access for ${scannerEmail}. Future scans for this event are now blocked.`,
      });
    } catch (error) {
      setFeedback({ tone: 'error', message: parseApiError(error).message });
    } finally {
      setRevokingId(null);
    }
  }

  if (eventQuery.isLoading) {
    return (
      <section className={`${afterhours.theme} ${styles.page}`}>
        <OrganizationLoading message="Loading event scanners…" />
      </section>
    );
  }

  if (eventQuery.isError || !eventQuery.data) {
    return (
      <section className={`${afterhours.theme} ${styles.page}`}>
        <Link
          to={`/organizations/${organizationId}/events`}
          className={styles.backLink}
        >
          ← Back to Events
        </Link>
        <AuthBanner
          tone="error"
          message={
            eventQuery.error
              ? parseApiError(eventQuery.error).message
              : 'Event not found.'
          }
        />
      </section>
    );
  }

  const event = eventQuery.data;
  const assignments = scannersQuery.data?.items ?? [];
  const meta = scannersQuery.data?.meta;
  const totalPages = meta ? Math.max(1, Math.ceil(meta.total / meta.limit)) : 1;
  const activeCount = assignments.filter((a) => a.status === 'ACTIVE').length;

  return (
    <section className={`${afterhours.theme} ${styles.page}`}>
      <header className={`${styles.headerRow} ${styles.pageHeading}`}>
        <div>
          <Link
            to={`/organizations/${organizationId}/events/${eventId}`}
            className={styles.backLink}
          >
            ← Back to {event.title}
          </Link>
          <span className={styles.kicker}>EVENT SCANNER STAFF</span>
          <h1 className={styles.title}>{event.title} — Scanners</h1>
          <p className={styles.subtitle}>
            Assign existing active Eventora users by email to verify QR tickets
            at the entrance. Revoked assignments remain visible as history.
          </p>
        </div>

        <div className={styles.headerActions}>
          <Link
            to={`/organizations/${organizationId}/events/${eventId}/reports`}
            className={styles.secondaryBtn}
          >
            Reports &amp; Buyers
          </Link>
          <Link
            to={`/organizations/${organizationId}/events/${eventId}/orders`}
            className={styles.secondaryBtn}
          >
            View Event Orders
          </Link>
        </div>
      </header>

      {isSuspended ? (
        <AuthBanner
          tone="warning"
          title="Organization Suspended"
          message="This organization is currently suspended. Assigning new scanners and revoking existing assignments are disabled, while historical assignment records and active gate check-in for existing scanners remain available."
        />
      ) : null}

      {feedback ? (
        <AuthBanner tone={feedback.tone} message={feedback.message} />
      ) : null}

      <div className={styles.card}>
        <div>
          <h2 className={styles.sectionTitle}>Assign New Scanner</h2>
          <p id="scanner-assignment-help" className={styles.helperText}>
            The user must already have an active verified Eventora account. They
            will receive an in-app notification immediately.
          </p>
        </div>
        <form
          onSubmit={(e) => void handleAssign(e)}
          className={styles.inlineForm}
          aria-busy={submitting}
        >
          <label className={styles.inlineField}>
            <span className={styles.labelText}>Scanner account email</span>
            <input
              type="email"
              required
              maxLength={255}
              placeholder="scanner@example.com"
              aria-describedby="scanner-assignment-help"
              disabled={submitting || isSuspended}
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              className={styles.input}
            />
          </label>
          <button
            type="submit"
            disabled={submitting || isSuspended}
            className={styles.primaryBtn}
          >
            {submitting ? 'Assigning…' : 'Assign Scanner'}
          </button>
        </form>
      </div>

      <div className={styles.card}>
        <div className={styles.headerRow}>
          <div>
            <h2 className={styles.sectionTitle}>
              Assignment History ({meta?.total ?? assignments.length})
            </h2>
            <p className={styles.helperText}>
              {activeCount} active on this page · check-in opens 2 hours before
              event start until event end.
            </p>
          </div>
        </div>

        {scannersQuery.isError ? (
          <AuthBanner
            tone="error"
            message={parseApiError(scannersQuery.error).message}
          />
        ) : scannersQuery.isLoading ? (
          <OrganizationLoading message="Loading scanner assignments…" />
        ) : assignments.length === 0 ? (
          <p className={styles.muted}>
            No scanners assigned to this event yet.
          </p>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table} role="table">
              <caption className={styles.srOnly}>
                Event scanner assignments and history
              </caption>
              <thead role="rowgroup">
                <tr role="row">
                  <th scope="col" role="columnheader">
                    Scanner
                  </th>
                  <th scope="col" role="columnheader">
                    Status
                  </th>
                  <th scope="col" role="columnheader">
                    Assigned At
                  </th>
                  <th scope="col" role="columnheader">
                    Revoked At
                  </th>
                  <th scope="col" role="columnheader">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {assignments.map((item) => (
                  <tr key={item.id} role="row">
                    <td role="cell" data-label="Scanner">
                      <div>
                        <strong>{item.user.name}</strong>
                      </div>
                      <div className={styles.mono}>{item.user.email}</div>
                    </td>
                    <td role="cell" data-label="Status">
                      <span
                        className={
                          item.status === 'ACTIVE'
                            ? styles.badgePaid
                            : styles.badgeExpired
                        }
                      >
                        {formatScannerAssignmentStatus(item.status)}
                      </span>
                    </td>
                    <td
                      className={styles.mono}
                      role="cell"
                      data-label="Assigned At"
                    >
                      {formatEventDateTime(item.createdAt)}
                    </td>
                    <td
                      className={styles.mono}
                      role="cell"
                      data-label="Revoked At"
                    >
                      {item.revokedAt
                        ? formatEventDateTime(item.revokedAt)
                        : '—'}
                    </td>
                    <td role="cell" data-label="Action">
                      {item.status === 'ACTIVE' ? (
                        <button
                          type="button"
                          disabled={revokingId === item.id || isSuspended}
                          onClick={() =>
                            void handleRevoke(item.id, item.user.email)
                          }
                          className={styles.secondaryBtn}
                        >
                          {revokingId === item.id ? 'Revoking…' : 'Revoke'}
                        </button>
                      ) : (
                        <span className={styles.helperText}>History kept</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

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
    </section>
  );
}
