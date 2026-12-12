import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { parseApiError } from '../../api/api-errors';
import {
  formatConversationStatus,
  formatOrderStatus,
} from '../../utils/status-labels';
import { AuthBanner } from '../auth/components/AuthBanner';
import { formatEventDateTime } from '../events/events.formatters';
import { fetchMyOrders } from '../orders/orders.api';
import orderStyles from '../orders/Orders.module.css';
import {
  fetchMySupportConversations,
  startOrContinueSupportConversation,
} from './support.api';
import type { ConversationStatus } from './support.types';

function conversationBadgeClass(status: ConversationStatus): string {
  if (status === 'RESOLVED') return orderStyles.badgePaid;
  if (status === 'IN_PROGRESS') return orderStyles.badgePending;
  return orderStyles.badgeReview;
}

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
    <section className={orderStyles.page}>
      <div className={orderStyles.headerRow}>
        <div>
          <span className={orderStyles.kicker}>CUSTOMER SUPPORT</span>
          <h1 className={orderStyles.title}>My Support Conversations</h1>
          <p className={orderStyles.subtitle}>
            Direct plain-text conversations with event organizers regarding
            orders, events, or questions.
          </p>
        </div>
        <Link to="/orders" className={orderStyles.secondaryBtn}>
          My Orders
        </Link>
      </div>

      {prefillOrgId || prefillOrderId || myOrders.length > 0 ? (
        <div className={orderStyles.card}>
          <div>
            <span className={orderStyles.kicker}>CONTACT ORGANIZER</span>
            <h2 className={orderStyles.sectionTitle} style={{ marginTop: '0.2rem' }}>
              {prefillOrderId
                ? contextLabel
                  ? `Support for ${contextLabel} (Order ${prefillOrderId.slice(0, 8)}…)`
                  : `Support for Order ${prefillOrderId}`
                : prefillOrgId
                  ? `Contact ${contextLabel || 'Organizer'}`
                  : 'Ask an Organizer About Your Order'}
            </h2>
            <p className={orderStyles.helperText}>
              One active thread stays open per topic until marked resolved, so
              any follow-up messages continue in the same conversation. To
              contact an organizer before ordering, click &ldquo;Contact
              Organizer&rdquo; on any <Link to="/events">event page</Link>.
            </p>
          </div>

          {startError ? <AuthBanner tone="error" message={startError} /> : null}

          <form
            onSubmit={(e) => void handleStartConversation(e)}
            className={orderStyles.form}
          >
            {!prefillOrgId && !prefillOrderId && myOrders.length > 0 ? (
              <label className={orderStyles.field}>
                <span className={orderStyles.labelText}>
                  Select one of your orders
                </span>
                <select
                  value={selectedOrderId}
                  onChange={(e) => setChosenOrderId(e.target.value)}
                  className={orderStyles.select}
                >
                  {myOrders.map((order) => (
                    <option key={order.id} value={order.id}>
                      {order.event.title}
                      {order.ticketType?.name ? ` · ${order.ticketType.name}` : ''} ·{' '}
                      {formatOrderStatus(order.status)} (
                      {formatEventDateTime(order.createdAt)})
                    </option>
                  ))}
                </select>
              </label>
            ) : null}

            <label className={orderStyles.field}>
              <span className={orderStyles.labelText}>
                Message ({firstMessage.trim().length}/1000)
              </span>
              <textarea
                rows={3}
                maxLength={1000}
                required
                placeholder="Write your question or payment/refund inquiry…"
                value={firstMessage}
                onChange={(e) => setFirstMessage(e.target.value)}
                className={orderStyles.input}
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
                className={orderStyles.primaryBtn}
              >
                {starting ? 'Sending…' : 'Send & Open Conversation →'}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {listQuery.isError ? (
        <AuthBanner
          tone="error"
          message={parseApiError(listQuery.error).message}
        />
      ) : listQuery.isLoading ? (
        <div className={orderStyles.card}>Loading support conversations…</div>
      ) : conversations.length === 0 ? (
        <div className={orderStyles.card}>
          <h2 className={orderStyles.sectionTitle}>No Support Threads Yet</h2>
          <p className={orderStyles.muted}>
            To start a conversation with an organizer, open any{' '}
            <Link to="/events">event page</Link>, organization profile, or order
            details page and click &ldquo;Contact Organizer&rdquo;.
          </p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {conversations.map((conv) => (
            <article key={conv.id} className={orderStyles.card}>
              <div className={orderStyles.headerRow}>
                <div>
                  <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                    <h2 className={orderStyles.sectionTitle}>
                      {conv.organization.name}
                    </h2>
                    {conv.unread ? (
                      <span className={orderStyles.badgePending}>UNREAD REPLY</span>
                    ) : null}
                  </div>
                  <p className={orderStyles.helperText}>
                    {conv.order
                      ? `Linked order (${formatOrderStatus(conv.order.status)})`
                      : 'General organization inquiry'}{' '}
                    · Last activity {formatEventDateTime(conv.lastMessageAt)}
                  </p>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap' }}>
                  <span className={conversationBadgeClass(conv.status)}>
                    {formatConversationStatus(conv.status)}
                  </span>
                  <Link
                    to={`/support/${conv.id}`}
                    className={orderStyles.primaryBtn}
                  >
                    Open Chat →
                  </Link>
                </div>
              </div>
            </article>
          ))}

          {meta && meta.total > meta.limit ? (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className={orderStyles.helperText}>
                Page {meta.page} of {totalPages} ({meta.total} conversations)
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
