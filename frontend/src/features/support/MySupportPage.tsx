import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { parseApiError } from '../../api/api-errors';
import { formatOrderStatus } from '../../utils/status-labels';
import { AuthBanner } from '../auth/components/AuthBanner';
import { formatEventDateTime } from '../events/events.formatters';
import { fetchMyOrders } from '../orders/orders.api';
import afterhours from '../../styles/Afterhours.module.css';
import { OrganizationLoading } from '../org-dashboard/OrganizationLoading';
import styles from './Support.module.css';
import {
  fetchMySupportConversations,
  startOrContinueSupportConversation,
} from './support.api';
import { SupportThreadList } from './SupportInbox';

export function MySupportPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const prefillOrgId = searchParams.get('organizationId') ?? '';
  const prefillOrderId = searchParams.get('orderId') ?? '';
  const contextLabel = searchParams.get('title') ?? '';

  const [page, setPage] = useState(1);
  const [chosenOrderId, setChosenOrderId] = useState('');
  const [firstMessage, setFirstMessage] = useState('');
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  const listQuery = useQuery({
    queryKey: ['support', 'mine', page],
    queryFn: () => fetchMySupportConversations({ page, limit: 20 }),
    retry: false,
  });

  const ordersQuery = useQuery({
    queryKey: ['support', 'order-options'],
    queryFn: () => fetchMyOrders({ page: 1, limit: 20 }),
    enabled: !prefillOrgId && !prefillOrderId,
    retry: false,
  });

  const myOrders = ordersQuery.data?.items ?? [];
  const selectedOrderId = chosenOrderId || myOrders[0]?.id || '';
  const targetOrgId = prefillOrgId;
  const targetOrderId =
    prefillOrderId || (!prefillOrgId ? selectedOrderId : '');

  async function handleStartConversation(e: FormEvent) {
    e.preventDefault();
    const trimmed = firstMessage.trim();
    if (!trimmed || starting || (!targetOrgId && !targetOrderId)) return;
    setStartError(null);
    setStarting(true);
    try {
      const res = await startOrContinueSupportConversation({
        ...(targetOrgId ? { organizationId: targetOrgId } : {}),
        ...(targetOrderId ? { orderId: targetOrderId } : {}),
        message: trimmed,
      });
      await queryClient.invalidateQueries({ queryKey: ['support'] });
      navigate(`/support/${res.conversation.id}`, {
        state: { reused: res.reused },
      });
    } catch (error) {
      setStartError(parseApiError(error).message);
      setStarting(false);
    }
  }

  const conversations = listQuery.data?.items ?? [];
  const meta = listQuery.data?.meta;
  const totalPages = meta ? Math.max(1, Math.ceil(meta.total / meta.limit)) : 1;

  return (
    <section className={`${afterhours.theme} ${styles.page}`}>
      <header className={`${styles.headerRow} ${styles.pageHeading}`}>
        <div>
          <span className={styles.kicker}>CUSTOMER SUPPORT</span>
          <h1 className={styles.title}>My Support Conversations</h1>
          <p className={styles.subtitle}>
            Direct plain-text conversations with event organizers regarding
            orders, events, or questions.
          </p>
        </div>
        <Link to="/orders" className={styles.secondaryBtn}>
          My Orders
        </Link>
      </header>
      <div className={styles.workspace}>
        <section className={styles.inboxPane} aria-label="Your support inbox">
          <div className={styles.inboxHeading}>
            <h2 className={styles.sectionTitle}>Inbox</h2>
            <a href="#new-support-request" className={styles.newRequestLink}>
              New support request ↗
            </a>
          </div>
          {listQuery.isError ? (
            <AuthBanner
              tone="error"
              message={parseApiError(listQuery.error).message}
            />
          ) : listQuery.isLoading ? (
            <OrganizationLoading message="Loading support conversations…" />
          ) : conversations.length === 0 ? (
            <div>
              <h2 className={styles.sectionTitle}>No Support Threads Yet</h2>
              <p className={styles.muted}>
                To start a conversation with an organizer, open any{' '}
                <Link to="/events">event page</Link>, organization profile, or
                order details page and click &ldquo;Contact Organizer&rdquo;.
              </p>
            </div>
          ) : (
            <>
              <SupportThreadList threads={conversations} view="customer" />
              {meta && meta.total > meta.limit ? (
                <div className={styles.pagination}>
                  <span className={styles.helperText}>
                    Page {meta.page} of {totalPages} ({meta.total}{' '}
                    conversations)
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
                      onClick={() =>
                        setPage((p) => Math.min(totalPages, p + 1))
                      }
                    >
                      Next
                    </button>
                  </div>
                </div>
              ) : null}
            </>
          )}
        </section>
        <section
          id="new-support-request"
          tabIndex={-1}
          className={styles.requestPane}
          aria-label="New support request"
        >
          {prefillOrgId || prefillOrderId || myOrders.length > 0 ? (
            <div className={styles.card}>
              <div>
                <span className={styles.kicker}>CONTACT ORGANIZER</span>
                <h2 className={styles.sectionTitle}>
                  {prefillOrderId
                    ? contextLabel
                      ? `Support for ${contextLabel} (Order ${prefillOrderId.slice(0, 8)}…)`
                      : `Support for Order ${prefillOrderId}`
                    : prefillOrgId
                      ? `Contact ${contextLabel || 'Organizer'}`
                      : 'Ask an Organizer About Your Order'}
                </h2>
                <p className={styles.helperText}>
                  One active thread stays open per topic until marked resolved,
                  so any follow-up messages continue in the same conversation.
                  To contact an organizer before ordering, click &ldquo;Contact
                  Organizer&rdquo; on any <Link to="/events">event page</Link>.
                </p>
              </div>

              {startError ? (
                <AuthBanner tone="error" message={startError} />
              ) : null}

              <form
                onSubmit={(e) => void handleStartConversation(e)}
                aria-busy={starting}
                className={styles.form}
              >
                {!prefillOrgId && !prefillOrderId && myOrders.length > 0 ? (
                  <label className={styles.field}>
                    <span className={styles.labelText}>
                      Select one of your orders
                    </span>
                    <select
                      value={selectedOrderId}
                      onChange={(e) => setChosenOrderId(e.target.value)}
                      className={styles.select}
                    >
                      {myOrders.map((order) => (
                        <option key={order.id} value={order.id}>
                          {order.event.title}
                          {order.ticketType?.name
                            ? ` · ${order.ticketType.name}`
                            : ''}{' '}
                          · {formatOrderStatus(order.status)} (
                          {formatEventDateTime(order.createdAt)})
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}

                <label className={styles.field}>
                  <span className={styles.labelText}>
                    Message ({firstMessage.trim().length}/1000)
                  </span>
                  <textarea
                    rows={3}
                    maxLength={1000}
                    required
                    placeholder="Write your question or payment/refund inquiry…"
                    value={firstMessage}
                    onChange={(e) => setFirstMessage(e.target.value)}
                    className={styles.input}
                  />
                </label>
                <div>
                  <button
                    type="submit"
                    disabled={
                      starting ||
                      firstMessage.trim().length === 0 ||
                      (!targetOrgId && !targetOrderId)
                    }
                    className={styles.primaryBtn}
                  >
                    {starting ? 'Sending…' : 'Send & Open Conversation →'}
                  </button>
                </div>
              </form>
            </div>
          ) : (
            <div className={styles.requestPlaceholder}>
              <span className={styles.kicker}>NEW SUPPORT REQUEST</span>
              <h2 className={styles.sectionTitle}>Talk to an organizer</h2>
              <p>
                Start from an event, organization profile, or order to keep your
                question connected to the right organizer.
              </p>
              <div className={styles.headerActions}>
                <Link to="/events" className={styles.primaryBtn}>
                  Explore Events
                </Link>
                <Link to="/orders" className={styles.secondaryBtn}>
                  My Orders
                </Link>
              </div>
            </div>
          )}
        </section>
      </div>
    </section>
  );
}
