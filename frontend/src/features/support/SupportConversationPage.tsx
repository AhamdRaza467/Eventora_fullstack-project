import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { parseApiError } from '../../api/api-errors';
import {
  formatConversationStatus,
  formatOrderStatus,
  formatPaymentStatus,
  formatReviewReason,
  formatSenderRole,
} from '../../utils/status-labels';
import { AuthBanner } from '../auth/components/AuthBanner';
import { formatEventDateTime, formatPricePkr } from '../events/events.formatters';
import orderStyles from '../orders/Orders.module.css';
import {
  fetchSupportConversation,
  fetchSupportMessages,
  sendSupportMessage,
  updateSupportConversationStatus,
} from './support.api';
import type {
  ConversationStatus,
  OrgConversationView,
  SupportMessage,
} from './support.types';

function badgeForStatus(status: ConversationStatus): string {
  if (status === 'RESOLVED') return orderStyles.badgePaid;
  if (status === 'IN_PROGRESS') return orderStyles.badgePending;
  return orderStyles.badgeReview;
}

function isOrgView(
  conv: unknown,
): conv is OrgConversationView {
  return Boolean(conv && typeof conv === 'object' && 'customer' in conv);
}

function mergeUniqueMessages(
  existing: SupportMessage[],
  incoming: SupportMessage[],
  position: 'prepend' | 'append',
): SupportMessage[] {
  const seen = new Set(existing.map((m) => m.id));
  const fresh = incoming.filter((m) => !seen.has(m.id));
  if (fresh.length === 0) return existing;
  return position === 'prepend' ? [...fresh, ...existing] : [...existing, ...fresh];
}

export function SupportConversationPage() {
  const { conversationId = '', organizationId = '' } = useParams();
  return (
    <ConversationRoom
      key={conversationId}
      conversationId={conversationId}
      organizationId={organizationId}
    />
  );
}

function ConversationRoom({
  conversationId,
  organizationId,
}: {
  conversationId: string;
  organizationId: string;
}) {
  const location = useLocation();
  const queryClient = useQueryClient();

  const reusedState = Boolean(
    (location.state as { reused?: boolean } | null)?.reused,
  );

  const [olderMessages, setOlderMessages] = useState<SupportMessage[]>([]);
  const [liveMessages, setLiveMessages] = useState<SupportMessage[]>([]);
  const [hasMoreOlderOverride, setHasMoreOlderOverride] = useState<boolean | null>(
    null,
  );
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderError, setOlderError] = useState<string | null>(null);

  const [replyBody, setReplyBody] = useState('');
  const [sending, setSending] = useState(false);
  const [actionError, setActionError] = useState<{
    message: string;
    activeConversationId?: string;
  } | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const convQuery = useQuery({
    queryKey: ['support', 'conversation', conversationId],
    queryFn: () => fetchSupportConversation(conversationId),
    enabled: Boolean(conversationId),
    retry: false,
  });

  const initialMessagesQuery = useQuery({
    queryKey: ['support', 'messages', 'initial', conversationId],
    queryFn: () => fetchSupportMessages(conversationId, { limit: 20 }),
    enabled: Boolean(conversationId) && convQuery.isSuccess,
    retry: false,
  });

  const messages = mergeUniqueMessages(
    olderMessages,
    mergeUniqueMessages(
      initialMessagesQuery.data?.items ?? [],
      liveMessages,
      'append',
    ),
    'append',
  );
  const hasMoreOlder =
    hasMoreOlderOverride ?? initialMessagesQuery.data?.meta.hasMore ?? false;
  const loadingInitialMessages = initialMessagesQuery.isLoading;
  const messagesError =
    olderError ??
    (initialMessagesQuery.error
      ? parseApiError(initialMessagesQuery.error).message
      : null);

  const messagesRef = useRef<SupportMessage[]>([]);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  // Poll strictly every 10 seconds using `after=<lastMessageId>` (FR-SUPPORT-10, 04-api §16.5)
  useEffect(() => {
    if (!conversationId || !convQuery.isSuccess) return;
    const timer = window.setInterval(() => {
      void (async () => {
        const current = messagesRef.current;
        const lastId = current[current.length - 1]?.id;
        try {
          const res = await fetchSupportMessages(conversationId, {
            limit: 100,
            ...(lastId ? { after: lastId } : {}),
          });
          if (res.items.length > 0) {
            setLiveMessages((prev) =>
              mergeUniqueMessages(prev, res.items, 'append'),
            );
            void queryClient.invalidateQueries({
              queryKey: ['support', 'conversation', conversationId],
            });
          }
        } catch {
          // Silent transient poll retry on next 10s tick.
        }
      })();
    }, 10_000);

    return () => window.clearInterval(timer);
  }, [conversationId, convQuery.isSuccess, queryClient]);

  async function handleLoadOlder() {
    const oldestId = messages[0]?.id;
    if (!oldestId || loadingOlder) return;
    setLoadingOlder(true);
    setOlderError(null);
    try {
      const res = await fetchSupportMessages(conversationId, {
        limit: 20,
        before: oldestId,
      });
      setOlderMessages((prev) => mergeUniqueMessages(prev, res.items, 'prepend'));
      setHasMoreOlderOverride(res.meta.hasMore);
    } catch (error) {
      setOlderError(parseApiError(error).message);
    } finally {
      setLoadingOlder(false);
    }
  }

  async function handleSend(e: FormEvent) {
    e.preventDefault();
    const trimmed = replyBody.trim();
    if (!trimmed || sending) return;
    setActionError(null);
    setSending(true);
    try {
      const res = await sendSupportMessage(conversationId, trimmed);
      setReplyBody('');
      setLiveMessages((prev) =>
        mergeUniqueMessages(prev, [res.message], 'append'),
      );
      await queryClient.invalidateQueries({
        queryKey: ['support', 'conversation', conversationId],
      });
      await queryClient.invalidateQueries({ queryKey: ['support', 'mine'] });
      await queryClient.invalidateQueries({ queryKey: ['support', 'org-inbox'] });
    } catch (error) {
      const parsed = parseApiError(error);
      const activeId =
        parsed.code === 'CONVERSATION_ALREADY_ACTIVE' &&
        typeof parsed.details?.conversationId === 'string'
          ? parsed.details.conversationId
          : undefined;
      setActionError({
        message: parsed.message,
        activeConversationId: activeId,
      });
    } finally {
      setSending(false);
    }
  }

  async function handleChangeStatus(status: 'IN_PROGRESS' | 'RESOLVED') {
    if (updatingStatus) return;
    setActionError(null);
    setUpdatingStatus(true);
    try {
      await updateSupportConversationStatus(conversationId, status);
      await queryClient.invalidateQueries({ queryKey: ['support'] });
    } catch (error) {
      setActionError({ message: parseApiError(error).message });
    } finally {
      setUpdatingStatus(false);
    }
  }

  if (convQuery.isLoading) {
    return <div className={orderStyles.card}>Loading conversation…</div>;
  }

  if (convQuery.isError || !convQuery.data) {
    return (
      <section className={orderStyles.page}>
        <Link
          to={organizationId ? `/organizations/${organizationId}/support` : '/support'}
          className={orderStyles.backLink}
        >
          ← Back to Support
        </Link>
        <AuthBanner
          tone="error"
          title="Conversation Unavailable"
          message={
            convQuery.error
              ? parseApiError(convQuery.error).message
              : 'Conversation not found.'
          }
        />
      </section>
    );
  }

  const conv = convQuery.data;
  const adminSide = isOrgView(conv);
  const backUrl =
    adminSide && organizationId
      ? `/organizations/${organizationId}/support`
      : '/support';

  return (
    <section className={orderStyles.page}>
      <Link to={backUrl} className={orderStyles.backLink}>
        ← Back to {adminSide && organizationId ? 'Organization Inbox' : 'Support'}
      </Link>

      <div className={orderStyles.headerRow}>
        <div>
          <span className={orderStyles.kicker}>
            {adminSide ? 'ORGANIZATION SUPPORT INBOX' : 'CUSTOMER SUPPORT'}
          </span>
          <h1 className={orderStyles.title}>
            {adminSide ? conv.customer.name : conv.organization.name}
          </h1>
          <p className={orderStyles.helperText}>
            Live updates active · Started {formatEventDateTime(conv.createdAt)}
          </p>
        </div>

        <span className={badgeForStatus(conv.status)}>
          {formatConversationStatus(conv.status)}
        </span>
      </div>

      {reusedState ? (
        <AuthBanner
          tone="info"
          title="Existing Conversation Continued"
          message="Your message was added to the active unresolved conversation for this topic."
        />
      ) : null}

      {messagesError ? <AuthBanner tone="error" message={messagesError} /> : null}
      {actionError ? (
        <AuthBanner
          tone="error"
          message={actionError.message}
          action={
            actionError.activeConversationId ? (
              <Link
                to={`/support/${actionError.activeConversationId}`}
                className={orderStyles.secondaryBtn}
              >
                Open Active Conversation →
              </Link>
            ) : undefined
          }
        />
      ) : null}

      <div className={orderStyles.layoutGrid}>
        <div className={orderStyles.card}>
          <div className={orderStyles.headerRow}>
            <h2 className={orderStyles.sectionTitle}>Messages</h2>
            {hasMoreOlder ? (
              <button
                type="button"
                disabled={loadingOlder}
                onClick={() => void handleLoadOlder()}
                className={orderStyles.secondaryBtn}
              >
                {loadingOlder ? 'Loading…' : 'Load Older Messages'}
              </button>
            ) : null}
          </div>

          {loadingInitialMessages ? (
            <p className={orderStyles.muted}>Loading message history…</p>
          ) : messages.length === 0 ? (
            <p className={orderStyles.muted}>No messages yet.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {messages.map((msg) => {
                const isOrgMsg = msg.senderRole === 'ORG_ADMIN';
                return (
                  <div
                    key={msg.id}
                    style={{
                      padding: '0.85rem 1rem',
                      borderRadius: 'var(--radius)',
                      border: '1px solid var(--outline-variant)',
                      backgroundColor: isOrgMsg
                        ? 'var(--surface-warm)'
                        : 'var(--surface)',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: '0.5rem',
                        flexWrap: 'wrap',
                        marginBottom: '0.35rem',
                      }}
                    >
                      <span className={orderStyles.helperText}>
                        <strong>{msg.sender.name}</strong> ·{' '}
                        <span>{formatSenderRole(msg.senderRole)}</span>
                      </span>
                      <span className={orderStyles.helperText}>
                        {formatEventDateTime(msg.createdAt)}
                      </span>
                    </div>
                    <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{msg.body}</p>
                  </div>
                );
              })}
            </div>
          )}

          <form onSubmit={(e) => void handleSend(e)} className={orderStyles.form}>
            <label className={orderStyles.field}>
              <span className={orderStyles.labelText}>
                {adminSide
                  ? 'Reply as Organization Admin'
                  : conv.status === 'RESOLVED'
                    ? 'Send a reply to reopen this conversation'
                    : 'Your reply'}{' '}
                ({replyBody.trim().length}/1000)
              </span>
              <textarea
                rows={3}
                maxLength={1000}
                required
                placeholder="Type plain-text message (max 1000 characters)…"
                value={replyBody}
                onChange={(e) => setReplyBody(e.target.value)}
                className={orderStyles.input}
              />
            </label>
            <div>
              <button
                type="submit"
                disabled={sending || replyBody.trim().length === 0}
                className={orderStyles.primaryBtn}
              >
                {sending ? 'Sending…' : 'Send Message'}
              </button>
            </div>
          </form>
        </div>

        <aside className={orderStyles.summaryCard}>
          <h2 className={orderStyles.sectionTitle}>Thread Details</h2>

          {adminSide ? (
            <>
              <dl className={orderStyles.dl}>
                <div className={orderStyles.dlRow}>
                  <dt className={orderStyles.muted}>Customer</dt>
                  <dd>
                    <strong>{conv.customer.name}</strong>
                  </dd>
                </div>
                <div className={orderStyles.dlRow}>
                  <dt className={orderStyles.muted}>Status</dt>
                  <dd>{formatConversationStatus(conv.status)}</dd>
                </div>
              </dl>

              {conv.order ? (
                <div
                  style={{
                    borderTop: '1px solid var(--outline-variant)',
                    paddingTop: '0.85rem',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.5rem',
                  }}
                >
                  <h3 className={orderStyles.sectionTitle} style={{ fontSize: '1rem' }}>
                    Linked Order Context
                  </h3>
                  <dl className={orderStyles.dl}>
                    <div className={orderStyles.dlRow}>
                      <dt className={orderStyles.muted}>Order</dt>
                      <dd className={orderStyles.mono}>{conv.order.id}</dd>
                    </div>
                    <div className={orderStyles.dlRow}>
                      <dt className={orderStyles.muted}>Order status</dt>
                      <dd>{formatOrderStatus(conv.order.status)}</dd>
                    </div>
                    {conv.order.reviewReason ? (
                      <div className={orderStyles.dlRow}>
                        <dt className={orderStyles.muted}>Review reason</dt>
                        <dd>{formatReviewReason(conv.order.reviewReason)}</dd>
                      </div>
                    ) : null}
                    <div className={orderStyles.dlRow}>
                      <dt className={orderStyles.muted}>Payment</dt>
                      <dd>{formatPaymentStatus(conv.order.paymentStatus)}</dd>
                    </div>
                    <div className={orderStyles.dlRow}>
                      <dt className={orderStyles.muted}>Amount</dt>
                      <dd className={orderStyles.mono}>
                        {formatPricePkr(conv.order.amountPaisa)}
                      </dd>
                    </div>
                    {conv.order.merchantReference ? (
                      <div className={orderStyles.dlRow}>
                        <dt className={orderStyles.muted}>Merchant ref</dt>
                        <dd className={orderStyles.mono}>
                          {conv.order.merchantReference}
                        </dd>
                      </div>
                    ) : null}
                    {conv.order.providerReference ? (
                      <div className={orderStyles.dlRow}>
                        <dt className={orderStyles.muted}>Provider ref</dt>
                        <dd className={orderStyles.mono}>
                          {conv.order.providerReference}
                        </dd>
                      </div>
                    ) : null}
                  </dl>
                  {organizationId &&
                  (conv.order.status === 'REVIEW_REQUIRED' ||
                    conv.order.status === 'REFUND_PENDING') ? (
                    <Link
                      to={`/organizations/${organizationId}/orders/needs-review`}
                      className={orderStyles.secondaryBtn}
                    >
                      Open Needs-Review Actions →
                    </Link>
                  ) : null}
                </div>
              ) : null}

              {conv.status !== 'RESOLVED' ? (
                <div
                  style={{
                    borderTop: '1px solid var(--outline-variant)',
                    paddingTop: '0.85rem',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.5rem',
                  }}
                >
                  <h3 className={orderStyles.sectionTitle} style={{ fontSize: '1rem' }}>
                    Status Actions
                  </h3>
                  {conv.status === 'OPEN' ? (
                    <button
                      type="button"
                      disabled={updatingStatus}
                      onClick={() => void handleChangeStatus('IN_PROGRESS')}
                      className={orderStyles.secondaryBtn}
                    >
                      Mark In Progress
                    </button>
                  ) : null}
                  <button
                    type="button"
                    disabled={updatingStatus}
                    onClick={() => void handleChangeStatus('RESOLVED')}
                    className={orderStyles.primaryBtn}
                  >
                    Mark Resolved
                  </button>
                </div>
              ) : (
                <p className={orderStyles.helperText}>
                  This thread is resolved. It reopens only if the customer sends
                  a new reply.
                </p>
              )}
            </>
          ) : (
            <dl className={orderStyles.dl}>
              <div className={orderStyles.dlRow}>
                <dt className={orderStyles.muted}>Organization</dt>
                <dd>
                  <Link to={`/o/${conv.organization.slug}`}>
                    <strong>{conv.organization.name}</strong>
                  </Link>
                </dd>
              </div>
              <div className={orderStyles.dlRow}>
                <dt className={orderStyles.muted}>Status</dt>
                <dd>{formatConversationStatus(conv.status)}</dd>
              </div>
              {conv.order ? (
                <div className={orderStyles.dlRow}>
                  <dt className={orderStyles.muted}>Linked order</dt>
                  <dd>
                    <Link to={`/orders/${conv.order.id}`}>
                      {formatOrderStatus(conv.order.status)} →
                    </Link>
                  </dd>
                </div>
              ) : null}
            </dl>
          )}
        </aside>
      </div>
    </section>
  );
}
