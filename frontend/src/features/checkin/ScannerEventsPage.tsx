import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { parseApiError } from '../../api/api-errors';
import { AuthBanner } from '../auth/components/AuthBanner';
import { formatEventDateRange } from '../events/events.formatters';
import afterhours from '../../styles/Afterhours.module.css';
import { OrganizationLoading } from '../org-dashboard/OrganizationLoading';
import styles from './Scanner.module.css';
import { fetchMyAssignedScannerEvents } from './checkin.api';
import { describeScanWindow, type ScanWindowTone } from './checkin.utils';

function windowBadgeClass(tone: ScanWindowTone): string {
  if (tone === 'open') return styles.badgePaid;
  if (tone === 'pending') return styles.badgePending;
  return styles.badgeExpired;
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
    <section className={`${afterhours.theme} ${styles.page}`}>
      <header className={`${styles.headerRow} ${styles.pageHeading}`}>
        <div>
          <span className={styles.kicker}>GATE CHECK-IN</span>
          <h1 className={styles.title}>Assigned Scanner Events</h1>
          <p className={styles.subtitle}>
            Events where you currently hold an active scanner assignment. Online
            verification checks ticket signature, event binding, and single-use
            status atomically.
          </p>
        </div>
      </header>

      {eventsQuery.isError ? (
        <AuthBanner
          tone="error"
          message={parseApiError(eventsQuery.error).message}
        />
      ) : eventsQuery.isLoading ? (
        <OrganizationLoading message="Loading assigned scanner events…" />
      ) : items.length === 0 ? (
        <div className={`${styles.card} ${styles.emptyState}`}>
          <span className={styles.stateMark} aria-hidden="true">
            ✳
          </span>
          <h2 className={styles.sectionTitle}>No Active Assignments</h2>
          <p className={styles.muted}>
            You are not currently assigned as an active scanner for any event.
            An organization admin can assign your account email from their event
            management dashboard.
          </p>
        </div>
      ) : (
        <div className={styles.assignmentList}>
          {items.map((item) => {
            const windowInfo = describeScanWindow(item.event, nowMs);
            return (
              <article
                key={item.assignmentId}
                className={`${styles.card} ${styles.assignmentCard}`}
              >
                <div className={styles.headerRow}>
                  <div>
                    <span className={styles.kicker}>
                      {item.organizationName}
                    </span>
                    <h2 className={styles.sectionTitle}>{item.event.title}</h2>
                    <p className={styles.muted}>
                      {item.event.venue} ·{' '}
                      {formatEventDateRange(
                        item.event.startTime,
                        item.event.endTime,
                      )}
                    </p>
                  </div>

                  <div className={styles.assignmentActions}>
                    <span className={windowBadgeClass(windowInfo.tone)}>
                      {windowInfo.label}
                    </span>
                    <Link
                      to={`/scanner/${item.event.id}`}
                      className={styles.primaryBtn}
                    >
                      Open QR Scanner →
                    </Link>
                  </div>
                </div>
              </article>
            );
          })}

          {meta && meta.total > meta.limit ? (
            <div className={styles.pagination}>
              <span className={styles.helperText}>
                Page {meta.page} of {totalPages} ({meta.total} assigned)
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
