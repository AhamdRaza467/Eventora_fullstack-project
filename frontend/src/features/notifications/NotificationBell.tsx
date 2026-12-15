import { useQuery } from '@tanstack/react-query';
import { Link, useLocation } from 'react-router-dom';
import { fetchUnreadCount } from './notifications.api';
import styles from './Notifications.module.css';

export function NotificationBell() {
  const location = useLocation();
  const isActive = location.pathname === '/notifications';

  const unreadQuery = useQuery({
    queryKey: ['notifications', 'unread-count'],
    queryFn: fetchUnreadCount,
    refetchInterval: 30_000,
    retry: false,
  });

  const count = unreadQuery.data?.unreadCount ?? 0;

  return (
    <Link
      to="/notifications"
      aria-label={
        count > 0 ? `Notifications (${count} unread)` : 'Notifications'
      }
      aria-current={isActive ? 'page' : undefined}
      className={`${styles.bellLink} ${isActive ? styles.bellLinkActive : ''}`}
    >
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        aria-hidden="true"
      >
        <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
        <path d="M13.73 21a2 2 0 0 1-3.46 0" />
      </svg>
      {count > 0 ? (
        <span className={styles.bellBadge}>{count > 99 ? '99+' : count}</span>
      ) : null}
    </Link>
  );
}
