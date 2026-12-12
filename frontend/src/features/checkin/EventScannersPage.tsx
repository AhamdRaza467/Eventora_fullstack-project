import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { parseApiError } from '../../api/api-errors';
import { formatScannerAssignmentStatus } from '../../utils/status-labels';
import { AuthBanner } from '../auth/components/AuthBanner';
import { fetchOrgEventDetails } from '../events/events.api';
import { formatEventDateTime } from '../events/events.formatters';
import { fetchOrganizationDetails } from '../org-dashboard/organizations.api';
import orderStyles from '../orders/Orders.module.css';
import checkinStyles from './Checkin.module.css';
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
    return <div className={orderStyles.card}>Loading event scanners…</div>;
  }

  if (eventQuery.isError || !eventQuery.data) {
    return (
      <section className={orderStyles.page}>
        <Link
          to={`/organizations/${organizationId}/events`}
          className={orderStyles.backLink}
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
    <section className={orderStyles.page}>
      <div className={orderStyles.headerRow}>
        <div>
          <Link
            to={`/organizations/${organizationId}/events/${eventId}`}
            className={orderStyles.backLink}
          >
            ← Back to {event.title}
          </Link>
          <span
            className={orderStyles.kicker}
            style={{ display: 'block', marginTop: '0.5rem' }}
          >
            EVENT SCANNER STAFF
          </span>
          <h1 className={orderStyles.title}>{event.title} — Scanners</h1>
          <p className={orderStyles.subtitle}>
            Assign existing active Eventora users by email to verify QR tickets
            at the entrance. Revoked assignments remain visible as history.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
          <Link
            to={`/organizations/${organizationId}/events/${eventId}/reports`}
            className={orderStyles.secondaryBtn}
          >
            Reports &amp; Buyers
          </Link>
          <Link
            to={`/organizations/${organizationId}/events/${eventId}/orders`}
            className={orderStyles.secondaryBtn}
          >
            View Event Orders
          </Link>
        </div>
      </div>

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

      <div className={orderStyles.card}>
        <div>
          <h2 className={orderStyles.sectionTitle}>Assign New Scanner</h2>
          <p className={orderStyles.helperText}>
            The user must already have an active verified Eventora account. They
            will receive an in-app notification immediately.
          </p>
        </div>
        <form onSubmit={(e) => void handleAssign(e)} className={checkinStyles.inlineForm}>
          <label className={checkinStyles.inlineField}>
            <span className={orderStyles.labelText}>Scanner account email</span>
            <input
              type="email"
              required
              maxLength={255}
              placeholder="scanner@example.com"
              disabled={submitting || isSuspended}
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              className={orderStyles.input}
            />
          </label>
          <button
            type="submit"
            disabled={submitting || isSuspended}
            className={orderStyles.primaryBtn}
          >
            {submitting ? 'Assigning…' : 'Assign Scanner'}
          </button>
        </form>
      </div>

      <div className={orderStyles.card}>
        <div className={orderStyles.headerRow}>
          <div>
            <h2 className={orderStyles.sectionTitle}>
              Assignment History ({meta?.total ?? assignments.length})
            </h2>
            <p className={orderStyles.helperText}>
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
          <p className={orderStyles.muted}>Loading scanner assignments…</p>
        ) : assignments.length === 0 ? (
          <p className={orderStyles.muted}>
            No scanners assigned to this event yet.
          </p>
        ) : (
          <div className={checkinStyles.tableWrap}>
            <table className={checkinStyles.table}>
              <thead>
                <tr>
                  <th>Scanner</th>
                  <th>Status</th>
                  <th>Assigned At</th>
                  <th>Revoked At</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {assignments.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <div>
                        <strong>{item.user.name}</strong>
                      </div>
                      <div className={orderStyles.mono}>{item.user.email}</div>
                    </td>
                    <td>
                      <span
                        className={
                          item.status === 'ACTIVE'
                            ? orderStyles.badgePaid
                            : orderStyles.badgeExpired
                        }
                      >
                        {formatScannerAssignmentStatus(item.status)}
                      </span>
                    </td>
                    <td className={orderStyles.mono}>
                      {formatEventDateTime(item.createdAt)}
                    </td>
                    <td className={orderStyles.mono}>
                      {item.revokedAt ? formatEventDateTime(item.revokedAt) : '—'}
                    </td>
                    <td>
                      {item.status === 'ACTIVE' ? (
                        <button
                          type="button"
                          disabled={revokingId === item.id || isSuspended}
                          onClick={() => void handleRevoke(item.id, item.user.email)}
                          className={orderStyles.secondaryBtn}
                        >
                          {revokingId === item.id ? 'Revoking…' : 'Revoke'}
                        </button>
                      ) : (
                        <span className={orderStyles.helperText}>History kept</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {meta && meta.total > meta.limit ? (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className={orderStyles.helperText}>
              Page {meta.page} of {totalPages} ({meta.total} total)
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
    </section>
  );
}
