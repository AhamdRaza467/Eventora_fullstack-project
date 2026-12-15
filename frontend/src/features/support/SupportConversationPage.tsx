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
import {
  formatEventDateTime,
  formatPricePkr,
} from '../events/events.formatters';
import afterhours from '../../styles/Afterhours.module.css';
import { OrganizationLoading } from '../org-dashboard/OrganizationLoading';
import styles from './Support.module.css';
import {
  fetchSupportConversation,
  fetchSupportMessages,
  sendSupportMessage,
  updateSupportConversationStatus,
} from './support.api';
import { SupportInboxRail, SupportMessageHistory } from './SupportInbox';
import type {
  ConversationStatus,
  OrgConversationView,
  SupportMessage,
} from './support.types';

function badgeForStatus(status: ConversationStatus): string {
  if (status === 'RESOLVED') return styles.badgePaid;
  if (status === 'IN_PROGRESS') return styles.badgePending;
  return styles.badgeReview;
}

function isOrgView(conv: unknown): conv is OrgConversationView {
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
  return position === 'prepend'
    ? [...fresh, ...existing]
    : [...existing, ...fresh];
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
    return (
      <section className={`${afterhours.theme} ${styles.page}`}>
        <OrganizationLoading message="Loading conversation…" />
      </section>
    );
  }

  if (convQuery.isError || !convQuery.data) {
    return (
      <section className={`${afterhours.theme} ${styles.page}`}>
        <Link
          to={
            organizationId
              ? `/organizations/${organizationId}/support`
              : '/support'
          }
          className={styles.backLink}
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
    <section className={`${afterhours.theme} ${styles.page}`}>
      <div className={`${styles.workspace} ${styles.conversationWorkspace}`}>
        <SupportInboxRail
          view={adminSide ? 'organization' : 'customer'}
          organizationId={organizationId}
          selectedThread={conv}
          selectedPreview={messages[messages.length - 1]?.body}
        />
        <div className={styles.conversationPane}>
          <Link to={backUrl} className={styles.backLink}>
            ← Back to{' '}
            {adminSide && organizationId ? 'Organization Inbox' : 'Support'}
          </Link>

          <header className={`${styles.headerRow} ${styles.pageHeading}`}>
            <div>
              <span className={styles.kicker}>
                {adminSide ? 'ORGANIZATION SUPPORT INBOX' : 'CUSTOMER SUPPORT'}
              </span>
              <h1 className={styles.title}>
                {adminSide ? conv.customer.name : conv.organization.name}
              </h1>
              <p className={styles.helperText}>
                Messages refresh automatically · Started{' '}
                {formatEventDateTime(conv.createdAt)}
              </p>
            </div>

            <span className={badgeForStatus(conv.status)}>
              {formatConversationStatus(conv.status)}
            </span>
          </header>

          {reusedState ? (
            <AuthBanner
              tone="info"
              title="Existing Conversation Continued"
              message="Your message was added to the active unresolved conversation for this topic."
            />
          ) : null}

          {messagesError ? (
            <AuthBanner tone="error" message={messagesError} />
          ) : null}
          {actionError ? (
            <AuthBanner
              tone="error"
              message={actionError.message}
              action={
                actionError.activeConversationId ? (
                  <Link
                    to={`/support/${actionError.activeConversationId}`}
                    className={styles.secondaryBtn}
                  >
                    Open Active Conversation →
                  </Link>
                ) : undefined
              }
            />
          ) : null}

          <div className={styles.conversationGrid}>
            <div className={`${styles.card} ${styles.messagesCard}`}>
              <div className={styles.headerRow}>
                <h2 className={styles.sectionTitle}>Messages</h2>
                {hasMoreOlder ? (
                  <button
                    type="button"
                    disabled={loadingOlder}
                    onClick={() => void handleLoadOlder()}
                    className={styles.secondaryBtn}
                  >
                    {loadingOlder ? 'Loading…' : 'Load Older Messages'}
                  </button>
                ) : null}
              </div>

              {loadingInitialMessages ? (
                <OrganizationLoading message="Loading message history…" />
              ) : messages.length === 0 ? (
                <p className={styles.muted}>No messages yet.</p>
              ) : (
                <SupportMessageHistory
                  messageIds={messages.map((message) => message.id)}
                >
                  {messages.map((msg) => {
                    const isOrgMsg = msg.senderRole === 'ORG_ADMIN';
                    return (
                      <div
                        key={msg.id}
                        className={`${styles.messageBubble} ${isOrgMsg === adminSide ? styles.messageOwn : ''}`}
                      >
                        <div className={styles.messageMeta}>
                          <span className={styles.helperText}>
                            <strong>{msg.sender.name}</strong> ·{' '}
                            <span>{formatSenderRole(msg.senderRole)}</span>
                          </span>
                          <time
                            dateTime={msg.createdAt}
                            className={styles.helperText}
                          >
                            {formatEventDateTime(msg.createdAt)}
                          </time>
                        </div>
                        <p className={styles.messageBody}>{msg.body}</p>
                      </div>
                    );
                  })}
                </SupportMessageHistory>
              )}

              <form
                onSubmit={(e) => void handleSend(e)}
                className={`${styles.form} ${styles.composer}`}
                aria-busy={sending}
              >
                <label className={styles.field}>
                  <span className={styles.labelText}>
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
                    className={styles.input}
                  />
                </label>
                <div>
                  <button
                    type="submit"
                    disabled={sending || replyBody.trim().length === 0}
                    className={styles.primaryBtn}
                  >
                    {sending ? 'Sending…' : 'Send Message'}
                  </button>
                </div>
              </form>
            </div>

            <aside className={styles.summaryCard}>
              <h2 className={styles.sectionTitle}>Thread Details</h2>

              {adminSide ? (
                <>
                  <dl className={styles.dl}>
                    <div className={styles.dlRow}>
                      <dt className={styles.muted}>Customer</dt>
                      <dd>
                        <strong>{conv.customer.name}</strong>
                      </dd>
                    </div>
                    <div className={styles.dlRow}>
                      <dt className={styles.muted}>Status</dt>
                      <dd>{formatConversationStatus(conv.status)}</dd>
                    </div>
                  </dl>

                  {conv.order ? (
                    <div className={styles.contextSection}>
                      <h3 className={styles.subsectionTitle}>
                        Linked Order Context
                      </h3>
                      <dl className={styles.dl}>
                        <div className={styles.dlRow}>
                          <dt className={styles.muted}>Order</dt>
                          <dd className={styles.mono}>{conv.order.id}</dd>
                        </div>
                        <div className={styles.dlRow}>
                          <dt className={styles.muted}>Order status</dt>
                          <dd>{formatOrderStatus(conv.order.status)}</dd>
                        </div>
                        {conv.order.reviewReason ? (
                          <div className={styles.dlRow}>
                            <dt className={styles.muted}>Review reason</dt>
                            <dd>
                              {formatReviewReason(conv.order.reviewReason)}
                            </dd>
                          </div>
                        ) : null}
                        <div className={styles.dlRow}>
                          <dt className={styles.muted}>Payment</dt>
                          <dd>
                            {formatPaymentStatus(conv.order.paymentStatus)}
                          </dd>
                        </div>
                        <div className={styles.dlRow}>
                          <dt className={styles.muted}>Amount</dt>
                          <dd className={styles.mono}>
                            {formatPricePkr(conv.order.amountPaisa)}
                          </dd>
                        </div>
                        {conv.order.merchantReference ? (
                          <div className={styles.dlRow}>
                            <dt className={styles.muted}>Merchant ref</dt>
                            <dd className={styles.mono}>
                              {conv.order.merchantReference}
                            </dd>
                          </div>
                        ) : null}
                        {conv.order.providerReference ? (
                          <div className={styles.dlRow}>
                            <dt className={styles.muted}>Provider ref</dt>
                            <dd className={styles.mono}>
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
                          className={styles.secondaryBtn}
                        >
                          Open Needs-Review Actions →
                        </Link>
                      ) : null}
                    </div>
                  ) : null}

                  {conv.status !== 'RESOLVED' ? (
                    <div className={styles.contextSection}>
                      <h3 className={styles.subsectionTitle}>Status Actions</h3>
                      {conv.status === 'OPEN' ? (
                        <button
                          type="button"
                          disabled={updatingStatus}
                          onClick={() => void handleChangeStatus('IN_PROGRESS')}
                          className={styles.secondaryBtn}
                        >
                          Mark In Progress
                        </button>
                      ) : null}
                      <button
                        type="button"
                        disabled={updatingStatus}
                        onClick={() => void handleChangeStatus('RESOLVED')}
                        className={styles.primaryBtn}
                      >
                        Mark Resolved
                      </button>
                    </div>
                  ) : (
                    <p className={styles.helperText}>
                      This thread is resolved. It reopens only if the customer
                      sends a new reply.
                    </p>
                  )}
                </>
              ) : (
                <dl className={styles.dl}>
                  <div className={styles.dlRow}>
                    <dt className={styles.muted}>Organization</dt>
                    <dd>
                      <Link to={`/o/${conv.organization.slug}`}>
                        <strong>{conv.organization.name}</strong>
                      </Link>
                    </dd>
                  </div>
                  <div className={styles.dlRow}>
                    <dt className={styles.muted}>Status</dt>
                    <dd>{formatConversationStatus(conv.status)}</dd>
                  </div>
                  {conv.order ? (
                    <div className={styles.dlRow}>
                      <dt className={styles.muted}>Linked order</dt>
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
        </div>
      </div>
    </section>
  );
}
