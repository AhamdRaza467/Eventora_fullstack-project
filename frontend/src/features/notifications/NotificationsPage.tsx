import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { parseApiError } from '../../api/api-errors';
import { formatNotificationType } from '../../utils/status-labels';
import { AuthBanner } from '../auth/components/AuthBanner';
import { OrganizationLoading } from '../org-dashboard/OrganizationLoading';
import {
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from './notifications.api';
import styles from './Notifications.module.css';

function formatTimestamp(iso: string): string {
  return new Date(iso).toLocaleString('en-PK', {
    timeZone: 'Asia/Karachi',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export function NotificationsPage() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [actionError, setActionError] = useState<string | null>(null);
  const limit = 20;

  const listQuery = useQuery({
    queryKey: ['notifications', 'list', page, limit],
    queryFn: () => fetchNotifications(page, limit),
  });

  const markOneMutation = useMutation({
    mutationFn: markNotificationRead,
    onSuccess: async () => {
      setActionError(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['notifications', 'list'] }),
        queryClient.invalidateQueries({
          queryKey: ['notifications', 'unread-count'],
        }),
      ]);
    },
    onError: (err) => {
      setActionError(parseApiError(err).message);
    },
  });

  const markAllMutation = useMutation({
    mutationFn: markAllNotificationsRead,
    onSuccess: async () => {
      setActionError(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['notifications', 'list'] }),
        queryClient.invalidateQueries({
          queryKey: ['notifications', 'unread-count'],
        }),
      ]);
    },
    onError: (err) => {
      setActionError(parseApiError(err).message);
    },
  });

  const items = listQuery.data?.items ?? [];
  const meta = listQuery.data?.meta;
  const totalPages = meta ? Math.max(1, Math.ceil(meta.total / meta.limit)) : 1;
  const hasUnread = items.some((n) => n.readAt === null);

  return (
    <section className={styles.page} aria-labelledby="notifications-title">
      <header className={styles.pageHeading}>
        <div>
          <span className={styles.kicker}>YOUR UPDATES</span>
          <h1 id="notifications-title" className={styles.title}>
            Notifications
          </h1>
          <p className={styles.subtitle}>
            In-app updates for your tickets, orders, and organization activity.
          </p>
        </div>
        <span className={styles.headingIcon} aria-hidden="true">
          <svg
            width="32"
            height="32"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          >
            <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
            <path d="M13.73 21a2 2 0 0 1-3.46 0" />
          </svg>
        </span>
      </header>

      <div className={styles.headerRow}>
        <div>
          <h2 id="notification-feed-title" className={styles.sectionTitle}>
            Activity feed
          </h2>
          <p className={styles.helperText}>Newest first · All times in PKT</p>
        </div>
        <button
          type="button"
          className={styles.primaryBtn}
          disabled={!hasUnread || markAllMutation.isPending}
          onClick={() => markAllMutation.mutate()}
          aria-busy={markAllMutation.isPending}
        >
          <span aria-hidden="true">✓</span>
          {markAllMutation.isPending ? 'Marking…' : 'Mark all as read'}
        </button>
      </div>

      {actionError ? <AuthBanner tone="error" message={actionError} /> : null}
      {listQuery.isError ? (
        <AuthBanner
          tone="error"
          message={parseApiError(listQuery.error).message}
        />
      ) : null}

      <div className={styles.srOnly} role="status" aria-live="polite">
        {markAllMutation.isPending || markOneMutation.isPending
          ? 'Updating read status…'
          : !actionError &&
              (markAllMutation.isSuccess || markOneMutation.isSuccess)
            ? 'Read status updated.'
            : ''}
      </div>

      {!listQuery.isLoading &&
      !listQuery.isError &&
      items.length > 0 &&
      !hasUnread ? (
        <div className={styles.caughtUp} role="status">
          <span className={styles.checkIcon} aria-hidden="true">
            ✓
          </span>
          <div>
            <strong>This page is up to date</strong>
            <p>No unread notifications on this page.</p>
          </div>
        </div>
      ) : null}

      <section
        className={styles.listCard}
        aria-labelledby="notification-feed-title"
        aria-busy={listQuery.isLoading}
      >
        {listQuery.isLoading ? (
          <OrganizationLoading message="Loading notifications…" />
        ) : listQuery.isError ? (
          <div className={styles.emptyState}>
            <span className={styles.stateIcon} aria-hidden="true">
              !
            </span>
            <h3>Notifications unavailable</h3>
            <p>
              Your updates could not be loaded. See the error above for details.
            </p>
          </div>
        ) : items.length === 0 ? (
          <div className={styles.emptyState}>
            <span className={styles.stateIcon} aria-hidden="true">
              ✳
            </span>
            <h3>You’re all caught up</h3>
            <p>
              You have no notifications yet. Your ticket, order, and
              organization updates will appear here.
            </p>
          </div>
        ) : (
          <ul className={styles.list}>
            {items.map((item) => {
              const isUnread = item.readAt === null;
              return (
                <li
                  key={item.id}
                  className={`${styles.item} ${isUnread ? styles.itemUnread : ''}`}
                >
                  <div className={styles.itemContent}>
                    <div className={styles.itemMeta}>
                      <span
                        className={
                          isUnread ? styles.unreadLabel : styles.readLabel
                        }
                      >
                        {isUnread ? (
                          <span
                            className={styles.unreadDot}
                            aria-hidden="true"
                          />
                        ) : null}
                        {isUnread ? 'Unread' : 'Read'}
                      </span>
                      <span className={styles.typeBadge}>
                        {formatNotificationType(item.type)}
                      </span>
                    </div>
                    <h3 className={styles.itemTitle}>{item.title}</h3>
                    <p className={styles.itemBody}>{item.body}</p>
                    <time
                      className={styles.timestamp}
                      dateTime={item.createdAt}
                    >
                      {formatTimestamp(item.createdAt)} PKT
                    </time>
                  </div>

                  {isUnread ? (
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      disabled={markOneMutation.isPending}
                      onClick={() => markOneMutation.mutate(item.id)}
                      aria-label={`Mark ${item.title} as read`}
                      aria-busy={
                        markOneMutation.isPending &&
                        markOneMutation.variables === item.id
                      }
                    >
                      {markOneMutation.isPending &&
                      markOneMutation.variables === item.id
                        ? 'Marking…'
                        : 'Mark read'}
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {meta && meta.total > meta.limit ? (
        <nav className={styles.pagination} aria-label="Notification pages">
          <span className={styles.helperText} aria-live="polite">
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
    </section>
  );
}
