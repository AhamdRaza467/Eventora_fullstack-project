import { useQuery } from '@tanstack/react-query';
import {
  type ReactNode,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { Link } from 'react-router-dom';
import type { PaginationMeta } from '../../types/api';
import { parseApiError } from '../../api/api-errors';
import {
  formatConversationStatus,
  formatOrderStatus,
  formatPaymentStatus,
} from '../../utils/status-labels';
import { AuthBanner } from '../auth/components/AuthBanner';
import {
  formatEventDateTime,
  formatPricePkr,
} from '../events/events.formatters';
import { OrganizationLoading } from '../org-dashboard/OrganizationLoading';
import {
  fetchMySupportConversations,
  fetchOrgSupportInbox,
} from './support.api';
import type {
  ConversationStatus,
  CustomerConversationView,
  OrgConversationView,
} from './support.types';
import styles from './Support.module.css';

type Thread = CustomerConversationView | OrgConversationView;
type InboxView = 'customer' | 'organization';

function isOrganizationThread(thread: Thread): thread is OrgConversationView {
  return 'customer' in thread;
}

function threadName(thread: Thread): string {
  return isOrganizationThread(thread)
    ? thread.customer.name
    : thread.organization.name;
}

function statusClass(status: ConversationStatus): string {
  if (status === 'RESOLVED') return styles.badgePaid;
  if (status === 'IN_PROGRESS') return styles.badgePending;
  return styles.badgeReview;
}

function threadContext(thread: Thread): string {
  if (!thread.order) return 'General organization inquiry';
  if (isOrganizationThread(thread)) {
    return `Order ${thread.order.id.slice(0, 8)}… · ${formatOrderStatus(thread.order.status)} · ${formatPricePkr(thread.order.amountPaisa)} · Payment: ${formatPaymentStatus(thread.order.paymentStatus)}`;
  }
  return `Linked order (${formatOrderStatus(thread.order.status)})`;
}

function threadUrl(
  thread: Thread,
  view: InboxView,
  organizationId?: string,
): string {
  return view === 'organization' && organizationId
    ? `/organizations/${organizationId}/support/${thread.id}`
    : `/support/${thread.id}`;
}

export function SupportThreadList({
  threads,
  view,
  organizationId,
  selectedId,
  selectedPreview,
}: {
  threads: readonly Thread[];
  view: InboxView;
  organizationId?: string;
  selectedId?: string;
  selectedPreview?: string;
}) {
  const searchId = useId();
  const [search, setSearch] = useState('');
  const query = search.trim().toLowerCase();
  const visible = threads.filter((thread) =>
    [threadName(thread), thread.id, thread.order?.id ?? '']
      .join(' ')
      .toLowerCase()
      .includes(query),
  );
  return (
    <div className={styles.threadList}>
      <label className={styles.field} htmlFor={searchId}>
        <span className={styles.labelText}>Search this page</span>
        <input
          id={searchId}
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Name or conversation/order ID"
          className={styles.input}
        />
      </label>
      {visible.length === 0 ? (
        <p className={styles.muted} role="status">
          No conversations on this page match your search.
        </p>
      ) : (
        <ul className={styles.threadItems} aria-label="Support conversations">
          {visible.map((thread) => (
            <li key={thread.id}>
              <Link
                to={threadUrl(thread, view, organizationId)}
                className={`${styles.threadLink} ${selectedId === thread.id ? styles.threadSelected : ''}`}
                aria-current={selectedId === thread.id ? 'page' : undefined}
              >
                <div className={styles.threadTop}>
                  <strong className={styles.threadName}>
                    {threadName(thread)}
                  </strong>
                  {thread.unread ? (
                    <span className={styles.unreadBadge}>
                      {view === 'organization' ? 'UNREAD' : 'UNREAD REPLY'}
                    </span>
                  ) : null}
                </div>
                <p className={styles.threadContext}>{threadContext(thread)}</p>
                {selectedId === thread.id && selectedPreview ? (
                  <p className={styles.threadPreview}>{selectedPreview}</p>
                ) : null}
                <div className={styles.threadBottom}>
                  <span className={statusClass(thread.status)}>
                    {formatConversationStatus(thread.status)}
                  </span>
                  <time dateTime={thread.lastMessageAt}>
                    Last activity {formatEventDateTime(thread.lastMessageAt)}
                  </time>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const INBOX_FILTERS: Array<{ label: string; value: ConversationStatus | '' }> =
  [
    { label: 'All', value: '' },
    { label: 'Open', value: 'OPEN' },
    { label: 'In Progress', value: 'IN_PROGRESS' },
    { label: 'Resolved', value: 'RESOLVED' },
  ];

/** Read-only inbox navigation. Message previews never fetch unread threads. */
export function SupportInboxRail({
  view,
  organizationId,
  selectedThread,
  selectedPreview,
}: {
  view: InboxView;
  organizationId: string;
  selectedThread: Thread;
  selectedPreview?: string;
}) {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<ConversationStatus | ''>('');
  const enabled = view === 'customer' || Boolean(organizationId);
  const inbox = useQuery<{ items: Thread[]; meta: PaginationMeta }>({
    queryKey:
      view === 'organization'
        ? ['support', 'org-inbox', organizationId, status, page]
        : ['support', 'mine', page],
    queryFn: () =>
      view === 'organization'
        ? fetchOrgSupportInbox(organizationId, {
            status: status || undefined,
            page,
            limit: 20,
          })
        : fetchMySupportConversations({ page, limit: 20 }),
    enabled,
    retry: false,
  });
  const threads: Thread[] = (inbox.data?.items ?? []).map((thread) =>
    thread.id === selectedThread.id ? selectedThread : thread,
  );
  const meta = inbox.data?.meta;
  const totalPages = meta ? Math.max(1, Math.ceil(meta.total / meta.limit)) : 1;
  const selectedOnPage = threads.some(
    (thread) => thread.id === selectedThread.id,
  );
  const newRequestTo = !isOrganizationThread(selectedThread)
    ? `/support?organizationId=${selectedThread.organization.id}&title=${encodeURIComponent(selectedThread.organization.name)}#new-support-request`
    : '/support#new-support-request';
  return (
    <aside
      className={`${styles.inboxPane} ${styles.desktopInbox}`}
      aria-label="Support inbox"
    >
      <div className={styles.inboxHeading}>
        <h2 className={styles.sectionTitle}>Inbox</h2>
        {view === 'customer' ? (
          <Link to={newRequestTo} className={styles.newRequestLink}>
            New request ↗
          </Link>
        ) : null}
      </div>
      {view === 'organization' && enabled ? (
        <div
          className={styles.filterRow}
          role="group"
          aria-label="Filter support threads by status"
        >
          {INBOX_FILTERS.map((filter) => (
            <button
              key={filter.label}
              type="button"
              className={`${styles.chip} ${status === filter.value ? styles.chipActive : ''}`}
              aria-pressed={status === filter.value}
              onClick={() => {
                setStatus(filter.value);
                setPage(1);
              }}
            >
              {filter.label}
            </button>
          ))}
        </div>
      ) : null}
      {!selectedOnPage ? (
        <div className={styles.selectedContext}>
          <span className={styles.labelText}>Selected conversation</span>
          <strong>{threadName(selectedThread)}</strong>
          <span className={statusClass(selectedThread.status)}>
            {formatConversationStatus(selectedThread.status)}
          </span>
          {selectedPreview ? (
            <p className={styles.threadPreview}>{selectedPreview}</p>
          ) : null}
        </div>
      ) : null}
      {!enabled ? (
        <p className={styles.muted}>
          Return to the organization inbox to browse its conversations.
        </p>
      ) : inbox.isError ? (
        <AuthBanner tone="error" message={parseApiError(inbox.error).message} />
      ) : inbox.isLoading ? (
        <OrganizationLoading message="Loading support inbox…" />
      ) : threads.length === 0 ? (
        <p className={styles.muted}>No conversations match this filter.</p>
      ) : (
        <SupportThreadList
          threads={threads}
          view={view}
          organizationId={organizationId}
          selectedId={selectedThread.id}
          selectedPreview={selectedPreview}
        />
      )}
      {meta && meta.total > meta.limit ? (
        <div className={styles.pagination}>
          <span className={styles.helperText}>
            Page {meta.page} of {totalPages}
          </span>
          <div className={styles.headerActions}>
            <button
              type="button"
              className={styles.secondaryBtn}
              disabled={page <= 1}
              onClick={() => setPage((value) => Math.max(1, value - 1))}
            >
              Previous
            </button>
            <button
              type="button"
              className={styles.secondaryBtn}
              disabled={page >= totalPages}
              onClick={() =>
                setPage((value) => Math.min(totalPages, value + 1))
              }
            >
              Next
            </button>
          </div>
        </div>
      ) : null}
    </aside>
  );
}

/** Presentation-only scrolling: keep older history anchored and follow the end only when already there. */
export function SupportMessageHistory({
  messageIds,
  children,
}: {
  messageIds: readonly string[];
  children: ReactNode;
}) {
  const region = useRef<HTMLDivElement>(null);
  const previous = useRef<{
    first?: string;
    last?: string;
    height: number;
    top: number;
  } | null>(null);
  const following = useRef(true);
  const first = messageIds[0],
    last = messageIds[messageIds.length - 1];
  useLayoutEffect(() => {
    const element = region.current;
    if (!element) return;
    const old = previous.current;
    if (!old) element.scrollTop = element.scrollHeight;
    else if (old.first !== first && old.last === last)
      element.scrollTop = old.top + element.scrollHeight - old.height;
    else if (old.last !== last && following.current)
      element.scrollTop = element.scrollHeight;
    previous.current = {
      first,
      last,
      height: element.scrollHeight,
      top: element.scrollTop,
    };
  }, [first, last]);
  return (
    <div
      ref={region}
      className={styles.messageHistory}
      tabIndex={0}
      role="region"
      aria-label="Conversation message history"
      onScroll={() => {
        const element = region.current;
        if (!element) return;
        following.current =
          element.scrollHeight - element.scrollTop - element.clientHeight < 80;
        if (previous.current) previous.current.top = element.scrollTop;
      }}
    >
      <div
        className={styles.messageLog}
        role="log"
        aria-live="polite"
        aria-relevant="additions text"
      >
        {children}
      </div>
    </div>
  );
}
