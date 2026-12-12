import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { parseApiError } from '../../api/api-errors';
import { AuthBanner } from '../auth/components/AuthBanner';
import { formatEventDateRange } from '../events/events.formatters';
import orderStyles from '../orders/Orders.module.css';
import { fetchMyAssignedScannerEvents } from './checkin.api';
import { describeScanWindow, type ScanWindowTone } from './checkin.utils';

function windowBadgeClass(tone: ScanWindowTone): string {
  if (tone === 'open') return orderStyles.badgePaid;
  if (tone === 'pending') return orderStyles.badgePending;
  return orderStyles.badgeExpired;
}

export function ScannerEventsPage() {
  const [page, setPage] = useState(1);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 15_000);
    return () => window.clearInterval(timer);
  }, []);

  const eventsQuery = useQuery({
    queryKey: ['scanner', 'events', page],
    queryFn: () => fetchMyAssignedScannerEvents({ page, limit: 20 }),
    retry: false,
  });

  const items = eventsQuery.data?.items ?? [];
  const meta = eventsQuery.data?.meta;
  const totalPages = meta ? Math.max(1, Math.ceil(meta.total / meta.limit)) : 1;

  return (
    <section className={orderStyles.page}>
      <div className={orderStyles.headerRow}>
        <div>
          <span className={orderStyles.kicker}>GATE CHECK-IN</span>
          <h1 className={orderStyles.title}>Assigned Scanner Events</h1>
          <p className={orderStyles.subtitle}>
            Events where you currently hold an active scanner assignment.
            Online verification checks ticket signature, event binding, and
            single-use status atomically.
          </p>
        </div>
      </div>

      {eventsQuery.isError ? (
        <AuthBanner
          tone="error"
          message={parseApiError(eventsQuery.error).message}
        />
      ) : eventsQuery.isLoading ? (
        <div className={orderStyles.card}>Loading assigned scanner events…</div>
      ) : items.length === 0 ? (
        <div className={orderStyles.card}>
          <h2 className={orderStyles.sectionTitle}>No Active Assignments</h2>
          <p className={orderStyles.muted}>
            You are not currently assigned as an active scanner for any event.
            An organization admin can assign your account email from their
            event management dashboard.
          </p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {items.map((item) => {
            const windowInfo = describeScanWindow(item.event, nowMs);
            return (
              <article key={item.assignmentId} className={orderStyles.card}>
                <div className={orderStyles.headerRow}>
                  <div>
                    <span className={orderStyles.kicker}>
                      {item.organizationName}
                    </span>
                    <h2 className={orderStyles.sectionTitle} style={{ marginTop: '0.2rem' }}>
                      {item.event.title}
                    </h2>
                    <p className={orderStyles.muted}>
                      {item.event.venue} ·{' '}
                      {formatEventDateRange(
                        item.event.startTime,
                        item.event.endTime,
                      )}
                    </p>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.5rem' }}>
                    <span className={windowBadgeClass(windowInfo.tone)}>
                      {windowInfo.label}
                    </span>
                    <Link
                      to={`/scanner/${item.event.id}`}
                      className={orderStyles.primaryBtn}
                    >
                      Open QR Scanner →
                    </Link>
                  </div>
                </div>
              </article>
            );
          })}

          {meta && meta.total > meta.limit ? (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className={orderStyles.helperText}>
                Page {meta.page} of {totalPages} ({meta.total} assigned)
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
