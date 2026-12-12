import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { parseApiError } from '../../api/api-errors';
import { formatNotificationType } from '../../utils/status-labels';
import { AuthBanner } from '../auth/components/AuthBanner';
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
    <section className={styles.page}>
      <div className={styles.headerRow}>
        <div>
          <h1 className={styles.title}>Notifications</h1>
          <p className={styles.subtitle}>
            In-app updates for your tickets, orders, and organization activity.
          </p>
        </div>
        <button
          type="button"
          className={styles.secondaryBtn}
          disabled={!hasUnread || markAllMutation.isPending}
          onClick={() => markAllMutation.mutate()}
        >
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

      <div className={styles.listCard}>
        {listQuery.isLoading ? (
          <div className={styles.emptyState}>Loading notifications…</div>
        ) : items.length === 0 ? (
          <div className={styles.emptyState}>
            You have no notifications yet.
          </div>
        ) : (
          items.map((item) => {
            const isUnread = item.readAt === null;
            return (
              <div
                key={item.id}
                className={`${styles.item} ${isUnread ? styles.itemUnread : ''}`}
              >
                <div className={styles.itemContent}>
                  <div className={styles.itemMeta}>
                    {isUnread ? (
                      <span
                        className={styles.unreadDot}
                        aria-label="Unread notification"
                      />
                    ) : null}
                    <span className={styles.typeBadge}>
                      {formatNotificationType(item.type)}
                    </span>
                    <span className={styles.timestamp}>
                      {formatTimestamp(item.createdAt)} PKT
                    </span>
                  </div>
                  <strong className={styles.itemTitle}>{item.title}</strong>
                  <p className={styles.itemBody}>{item.body}</p>
                </div>

                {isUnread ? (
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    disabled={markOneMutation.isPending}
                    onClick={() => markOneMutation.mutate(item.id)}
                  >
                    Mark read
                  </button>
                ) : null}
              </div>
            );
          })
        )}
      </div>

      {meta && meta.total > meta.limit ? (
        <div className={styles.pagination}>
          <span className={styles.timestamp}>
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
    </section>
  );
}
