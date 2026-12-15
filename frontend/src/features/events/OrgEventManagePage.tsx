import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { parseApiError } from '../../api/api-errors';
import { AuthBanner } from '../auth/components/AuthBanner';
import { fetchOrganizationDetails } from '../org-dashboard/organizations.api';
import {
  cancelOrgEvent,
  deleteOrgDraftEvent,
  fetchOrgEventDetails,
  publishOrgEvent,
  updateOrgEvent,
} from './events.api';
import {
  EVENT_CATEGORIES,
  EVENT_CATEGORY_LABELS,
  formatEventDateTime,
  formatPublishPreconditionMessage,
  isoToLocalInputValue,
  localInputValueToIso,
} from './events.formatters';
import { type EventFormValues, eventFormSchema } from './events.schemas';
import { OrganizationLoading } from '../org-dashboard/OrganizationLoading';
import afterhours from '../../styles/Afterhours.module.css';
import styles from './OrganizerEvents.module.css';
import type { OrganizationEventDetail } from './events.types';
import { TicketTypesSection } from './TicketTypesSection';

function EventManageEditor({
  organizationId,
  event,
  orgSuspended,
}: {
  organizationId: string;
  event: OrganizationEventDetail;
  orgSuspended: boolean;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [feedback, setFeedback] = useState<{
    tone: 'error' | 'success' | 'info';
    title?: string;
    message: string;
  } | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [confirmMode, setConfirmMode] = useState<'delete' | 'cancel' | null>(
    null,
  );
  const [renderedAt] = useState(() => Date.now());

  const isDraft = event.status === 'DRAFT';
  const isPublished = event.status === 'PUBLISHED';
  const isCancelled = event.status === 'CANCELLED';
  const editBlocked = orgSuspended || isCancelled;

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting, isDirty, dirtyFields },
  } = useForm<EventFormValues>({
    resolver: zodResolver(eventFormSchema),
    defaultValues: {
      title: event.title,
      category: event.category,
      description: event.description,
      venue: event.venue,
      startTime: isoToLocalInputValue(event.startTime),
      endTime: isoToLocalInputValue(event.endTime),
      capacity: event.capacity,
      coverImageUrl: event.coverImageUrl ?? '',
    },
  });

  useEffect(() => {
    reset({
      title: event.title,
      category: event.category,
      description: event.description,
      venue: event.venue,
      startTime: isoToLocalInputValue(event.startTime),
      endTime: isoToLocalInputValue(event.endTime),
      capacity: event.capacity,
      coverImageUrl: event.coverImageUrl ?? '',
    });
  }, [event, reset]);

  const totalAllocated = event.ticketTypes.reduce(
    (sum, t) => sum + t.quantity,
    0,
  );
  const hasTicketTypes = event.ticketTypes.length > 0;
  const startsInFuture = new Date(event.startTime).getTime() > renderedAt;
  const withinCapacity = totalAllocated <= event.capacity;

  async function invalidateEventQueries() {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: ['organizations', organizationId, 'events', event.id],
      }),
      queryClient.invalidateQueries({
        queryKey: ['organizations', organizationId, 'events'],
      }),
      queryClient.invalidateQueries({
        queryKey: ['events', 'public'],
      }),
      queryClient.invalidateQueries({
        queryKey: ['organizations', 'public'],
      }),
    ]);
  }

  async function onSaveEdits(values: EventFormValues) {
    setFeedback(null);
    const payload: Record<string, string | number | null> = {};

    if (!isPublished) {
      if (dirtyFields.title) payload.title = values.title.trim();
      if (dirtyFields.category) payload.category = values.category;
      if (dirtyFields.description)
        payload.description = values.description.trim();
      if (dirtyFields.coverImageUrl) {
        payload.coverImageUrl = values.coverImageUrl.trim() || null;
      }
    }

    if (dirtyFields.venue) payload.venue = values.venue.trim();
    if (dirtyFields.capacity) payload.capacity = values.capacity;

    if (dirtyFields.startTime) {
      const startIso = localInputValueToIso(values.startTime);
      if (!startIso) {
        setFeedback({
          tone: 'error',
          message: 'Please provide a valid start date and time.',
        });
        return;
      }
      payload.startTime = startIso;
    }

    if (dirtyFields.endTime) {
      const endIso = localInputValueToIso(values.endTime);
      if (!endIso) {
        setFeedback({
          tone: 'error',
          message: 'Please provide a valid end date and time.',
        });
        return;
      }
      payload.endTime = endIso;
    }

    if (Object.keys(payload).length === 0) {
      setFeedback({ tone: 'info', message: 'No changes to save.' });
      return;
    }

    try {
      await updateOrgEvent(organizationId, event.id, payload);
      await invalidateEventQueries();
      setFeedback({
        tone: 'success',
        message: isPublished
          ? 'Published event updated. Other organization admins have been notified of any schedule or venue changes.'
          : 'Draft event updated.',
      });
    } catch (error) {
      const parsed = parseApiError(error);
      for (const field of [
        'title',
        'category',
        'description',
        'venue',
        'startTime',
        'endTime',
        'capacity',
        'coverImageUrl',
      ] as const) {
        if (parsed.fieldErrors[field]?.[0]) {
          setError(field, { type: 'server', message: parsed.fieldErrors[field][0] });
        }
      }
      setFeedback({ tone: 'error', message: parsed.message });
    }
  }

  async function handlePublish() {
    setFeedback(null);
    setActionBusy(true);
    try {
      await publishOrgEvent(organizationId, event.id);
      await invalidateEventQueries();
      setConfirmMode(null);
      setFeedback({
        tone: 'success',
        message: 'Event published and is now visible in public discovery.',
      });
    } catch (error) {
      const parsed = parseApiError(error);
      const reasonText =
        parsed.code === 'PUBLISH_PRECONDITION_FAILED'
          ? formatPublishPreconditionMessage(parsed.details)
          : null;
      setFeedback({
        tone: 'error',
        title:
          parsed.code === 'PUBLISH_PRECONDITION_FAILED'
            ? 'Cannot Publish Yet'
            : undefined,
        message: reasonText || parsed.message,
      });
    } finally {
      setActionBusy(false);
    }
  }

  async function handleDeleteDraft() {
    setFeedback(null);
    setActionBusy(true);
    try {
      await deleteOrgDraftEvent(organizationId, event.id);
      await queryClient.invalidateQueries({
        queryKey: ['organizations', organizationId, 'events'],
      });
      navigate(`/organizations/${organizationId}/events`, { replace: true });
    } catch (error) {
      setFeedback({ tone: 'error', message: parseApiError(error).message });
      setConfirmMode(null);
    } finally {
      setActionBusy(false);
    }
  }

  async function handleCancelEvent() {
    setFeedback(null);
    setActionBusy(true);
    try {
      await cancelOrgEvent(organizationId, event.id);
      await invalidateEventQueries();
      setConfirmMode(null);
      setFeedback({
        tone: 'info',
        message: 'This event has been permanently cancelled.',
      });
    } catch (error) {
      setFeedback({ tone: 'error', message: parseApiError(error).message });
    } finally {
      setActionBusy(false);
    }
  }

  return (
    <div className={`${afterhours.theme} ${styles.page}`}>
      <header
        className={`${styles.headerRow} ${styles.pageHeading} ${styles.workspaceHeader}`}
      >
        <div>
          <Link
            to={`/organizations/${organizationId}/events`}
            className={styles.backLink}
          >
            ← Back to Events
          </Link>
          <div className={styles.badgeRow}>
            <h1 className={styles.title}>{event.title}</h1>
            <span
              className={
                isPublished
                  ? styles.badgePublished
                  : isCancelled
                    ? styles.badgeCancelled
                    : styles.badgeDraft
              }
            >
              {event.status}
            </span>
            <span className={styles.badgeCategory}>
              {EVENT_CATEGORY_LABELS[event.category] ?? event.category}
            </span>
          </div>
          <p className={styles.helperText}>
            Created {formatEventDateTime(event.createdAt)}
            {event.publishedAt
              ? ` · Published ${formatEventDateTime(event.publishedAt)}`
              : ''}
            {event.cancelledAt
              ? ` · Cancelled ${formatEventDateTime(event.cancelledAt)}`
              : ''}
          </p>
        </div>

        <div className={styles.headerActions}>
          <Link
            to={`/organizations/${organizationId}/events/${event.id}/orders`}
            className={styles.secondaryBtn}
          >
            Event Orders
          </Link>
          <Link
            to={`/organizations/${organizationId}/events/${event.id}/scanners`}
            className={styles.secondaryBtn}
          >
            Scanners
          </Link>
          <Link
            to={`/organizations/${organizationId}/events/${event.id}/reports`}
            className={styles.secondaryBtn}
          >
            Reports &amp; Buyers
          </Link>
          {isPublished ? (
            <Link to={`/events/${event.id}`} className={styles.secondaryBtn}>
              View Public Page
            </Link>
          ) : null}
          {isDraft ? (
            <button
              type="button"
              disabled={actionBusy || orgSuspended}
              onClick={() => void handlePublish()}
              className={styles.primaryBtn}
            >
              {actionBusy ? 'Publishing…' : 'Publish Event'}
            </button>
          ) : null}
          {isPublished ? (
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => setConfirmMode('cancel')}
              className={styles.dangerBtn}
            >
              Cancel Event
            </button>
          ) : null}
          {isDraft ? (
            <button
              type="button"
              disabled={actionBusy || orgSuspended || hasTicketTypes}
              title={
                hasTicketTypes
                  ? 'Delete all ticket types first before deleting a draft'
                  : undefined
              }
              onClick={() => setConfirmMode('delete')}
              className={styles.dangerBtn}
            >
              Delete Draft
            </button>
          ) : null}
        </div>
      </header>

      {orgSuspended ? (
        <AuthBanner
          tone="warning"
          title="Organization Suspended"
          message="Editing, publishing, and ticket type changes are blocked while the organization is suspended. You can still cancel a published event if needed."
        />
      ) : null}

      {isCancelled ? (
        <AuthBanner
          tone="error"
          title="Event Cancelled"
          message="Cancelled events are read-only and hidden from public discovery."
        />
      ) : null}

      {feedback ? (
        <AuthBanner
          tone={feedback.tone}
          title={feedback.title}
          message={feedback.message}
        />
      ) : null}

      {confirmMode === 'cancel' ? (
        <div className={`${styles.card} ${styles.confirmation}`}>
          <h2 className={styles.sectionTitle}>Confirm Event Cancellation</h2>
          <p className={styles.muted}>
            Cancelling <strong>{event.title}</strong> is permanent and cannot be
            undone. Sales will stop immediately and other organization admins
            will be notified.
          </p>
          <div className={styles.headerActions}>
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => void handleCancelEvent()}
              className={styles.dangerBtn}
            >
              {actionBusy ? 'Cancelling…' : 'Yes, Cancel Event Permanently'}
            </button>
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => setConfirmMode(null)}
              className={styles.secondaryBtn}
            >
              Keep Event
            </button>
          </div>
        </div>
      ) : null}

      {confirmMode === 'delete' ? (
        <div className={`${styles.card} ${styles.confirmation}`}>
          <h2 className={styles.sectionTitle}>Delete Draft Event?</h2>
          <p className={styles.muted}>
            This permanently deletes draft <strong>{event.title}</strong>.
          </p>
          <div className={styles.headerActions}>
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => void handleDeleteDraft()}
              className={styles.dangerBtn}
            >
              {actionBusy ? 'Deleting…' : 'Confirm Delete Draft'}
            </button>
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => setConfirmMode(null)}
              className={styles.secondaryBtn}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      {isDraft ? (
        <div className={styles.card}>
          <h2 className={styles.sectionTitle}>Publishing Checklist</h2>
          <ul className={styles.checklist}>
            <li
              className={hasTicketTypes ? styles.checkPass : styles.checkFail}
            >
              {hasTicketTypes ? '✓' : '○'} At least one ticket type configured (
              {event.ticketTypes.length} configured)
            </li>
            <li
              className={startsInFuture ? styles.checkPass : styles.checkFail}
            >
              {startsInFuture ? '✓' : '○'} Start date &amp; time is in the
              future
            </li>
            <li
              className={withinCapacity ? styles.checkPass : styles.checkFail}
            >
              {withinCapacity ? '✓' : '○'} Ticket quantities ({totalAllocated})
              do not exceed capacity ({event.capacity})
            </li>
          </ul>
          {hasTicketTypes ? (
            <p className={styles.helperText}>
              To delete this draft event, remove all ticket types below first.
            </p>
          ) : null}
        </div>
      ) : null}

      <form
        onSubmit={handleSubmit(onSaveEdits)}
        aria-busy={isSubmitting}
        className={`${styles.card} ${styles.form}`}
        noValidate
      >
        <div>
          <h2 className={styles.sectionTitle}>Event Details</h2>
          {isPublished ? (
            <p className={styles.helperText}>
              Because this event is published, only schedule (start/end time),
              venue, and capacity can be edited. Schedule or venue edits notify
              other organization admins.
            </p>
          ) : null}
        </div>

        <fieldset className={styles.formSection}>
          <legend>Event essentials</legend>
          <div className={styles.twoCol}>
            <div className={styles.field}>
              <label htmlFor="edit-ev-title" className={styles.labelText}>
                Event title
              </label>
              <input
                id="edit-ev-title"
                type="text"
                disabled={editBlocked || isPublished || isSubmitting}
                aria-invalid={errors.title ? 'true' : undefined}
                aria-describedby={
                  errors.title ? 'edit-ev-title-error' : undefined
                }
                className={`${styles.input} ${errors.title ? styles.inputInvalid : ''}`}
                {...register('title')}
              />
              {errors.title ? (
                <span
                  id="edit-ev-title-error"
                  className={styles.fieldError}
                  role="alert"
                >
                  {errors.title.message}
                </span>
              ) : null}
            </div>

            <div className={styles.field}>
              <label htmlFor="edit-ev-cat" className={styles.labelText}>
                Category
              </label>
              <select
                id="edit-ev-cat"
                disabled={editBlocked || isPublished || isSubmitting}
                className={styles.select}
                {...register('category')}
              >
                {EVENT_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {EVENT_CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className={styles.twoCol}>
            <div className={styles.field}>
              <label htmlFor="edit-ev-venue" className={styles.labelText}>
                Venue
              </label>
              <input
                id="edit-ev-venue"
                type="text"
                disabled={editBlocked || isSubmitting}
                aria-invalid={errors.venue ? 'true' : undefined}
                aria-describedby={errors.venue ? 'edit-ev-venue-error' : undefined}
                className={`${styles.input} ${errors.venue ? styles.inputInvalid : ''}`}
                {...register('venue')}
              />
              {errors.venue ? (
                <span id="edit-ev-venue-error" className={styles.fieldError} role="alert">
                  {errors.venue.message}
                </span>
              ) : null}
            </div>

            <div className={styles.field}>
              <label htmlFor="edit-ev-cap" className={styles.labelText}>
                Total capacity (minimum {Math.max(1, totalAllocated)} allocated)
              </label>
              <input
                id="edit-ev-cap"
                type="number"
                min={1}
                max={5000}
                disabled={editBlocked || isSubmitting}
                aria-invalid={errors.capacity ? 'true' : undefined}
                aria-describedby={
                  errors.capacity ? 'edit-ev-cap-error' : undefined
                }
                className={`${styles.input} ${errors.capacity ? styles.inputInvalid : ''}`}
                {...register('capacity', { valueAsNumber: true })}
              />
              {errors.capacity ? (
                <span
                  id="edit-ev-cap-error"
                  className={styles.fieldError}
                  role="alert"
                >
                  {errors.capacity.message}
                </span>
              ) : null}
            </div>
          </div>
        </fieldset>
        <fieldset className={styles.formSection}>
          <legend>Schedule</legend>
          <div className={styles.twoCol}>
            <div className={styles.field}>
              <label htmlFor="edit-ev-start" className={styles.labelText}>
                Start date &amp; time
              </label>
              <input
                id="edit-ev-start"
                type="datetime-local"
                disabled={editBlocked || isSubmitting}
                aria-invalid={errors.startTime ? 'true' : undefined}
                aria-describedby={
                  errors.startTime ? 'edit-ev-start-error' : undefined
                }
                className={`${styles.input} ${errors.startTime ? styles.inputInvalid : ''}`}
                {...register('startTime')}
              />
              {errors.startTime ? (
                <span
                  id="edit-ev-start-error"
                  className={styles.fieldError}
                  role="alert"
                >
                  {errors.startTime.message}
                </span>
              ) : null}
            </div>

            <div className={styles.field}>
              <label htmlFor="edit-ev-end" className={styles.labelText}>
                End date &amp; time
              </label>
              <input
                id="edit-ev-end"
                type="datetime-local"
                disabled={editBlocked || isSubmitting}
                aria-invalid={errors.endTime ? 'true' : undefined}
                aria-describedby={
                  errors.endTime ? 'edit-ev-end-error' : undefined
                }
                className={`${styles.input} ${errors.endTime ? styles.inputInvalid : ''}`}
                {...register('endTime')}
              />
              {errors.endTime ? (
                <span
                  id="edit-ev-end-error"
                  className={styles.fieldError}
                  role="alert"
                >
                  {errors.endTime.message}
                </span>
              ) : null}
            </div>
          </div>
        </fieldset>
        <fieldset className={styles.formSection}>
          <legend>Event story &amp; cover</legend>
          <div className={styles.field}>
            <label htmlFor="edit-ev-cover" className={styles.labelText}>
              Cover image URL
            </label>
            <input
              id="edit-ev-cover"
              type="url"
              disabled={editBlocked || isPublished || isSubmitting}
              aria-invalid={errors.coverImageUrl ? 'true' : undefined}
              aria-describedby={
                errors.coverImageUrl ? 'edit-ev-cover-error' : undefined
              }
              className={`${styles.input} ${errors.coverImageUrl ? styles.inputInvalid : ''}`}
              {...register('coverImageUrl')}
            />
            {errors.coverImageUrl ? (
              <span
                id="edit-ev-cover-error"
                className={styles.fieldError}
                role="alert"
              >
                {errors.coverImageUrl.message}
              </span>
            ) : null}
          </div>

          <div className={styles.field}>
            <label htmlFor="edit-ev-desc" className={styles.labelText}>
              Description
            </label>
            <textarea
              id="edit-ev-desc"
              rows={4}
              disabled={editBlocked || isPublished || isSubmitting}
              aria-invalid={errors.description ? 'true' : undefined}
              aria-describedby={
                errors.description ? 'edit-ev-desc-error' : undefined
              }
              className={`${styles.textarea} ${errors.description ? styles.inputInvalid : ''}`}
              {...register('description')}
            />
            {errors.description ? (
              <span
                id="edit-ev-desc-error"
                className={styles.fieldError}
                role="alert"
              >
                {errors.description.message}
              </span>
            ) : null}
          </div>
        </fieldset>
        {!editBlocked ? (
          <div>
            <button
              type="submit"
              disabled={isSubmitting || !isDirty}
              className={styles.primaryBtn}
            >
              {isSubmitting ? 'Saving changes…' : 'Save Changes'}
            </button>
          </div>
        ) : null}
      </form>

      <TicketTypesSection
        organizationId={organizationId}
        eventId={event.id}
        eventCapacity={event.capacity}
        eventStatus={event.status}
        orgSuspended={orgSuspended}
        ticketTypes={event.ticketTypes}
      />
    </div>
  );
}

export function OrgEventManagePage() {
  const { organizationId = '', eventId = '' } = useParams();

  const orgQuery = useQuery({
    queryKey: ['organizations', 'detail', organizationId],
    queryFn: () => fetchOrganizationDetails(organizationId),
    enabled: Boolean(organizationId),
    retry: false,
  });

  const eventQuery = useQuery({
    queryKey: ['organizations', organizationId, 'events', eventId],
    queryFn: () => fetchOrgEventDetails(organizationId, eventId),
    enabled: Boolean(organizationId) && Boolean(eventId) && orgQuery.isSuccess,
    retry: false,
  });

  if (orgQuery.isLoading || eventQuery.isLoading) {
    return (
      <section className={`${afterhours.theme} ${styles.page}`}>
        <OrganizationLoading message="Loading event workspace…" />
      </section>
    );
  }

  if (orgQuery.isError) {
    return (
      <section className={`${afterhours.theme} ${styles.page}`}>
        <Link to="/organizations" className={styles.backLink}>
          ← Back to Organizations
        </Link>
        <AuthBanner
          tone="error"
          message={parseApiError(orgQuery.error).message}
        />
      </section>
    );
  }

  if (eventQuery.isError || !eventQuery.data || !orgQuery.data) {
    return (
      <section className={`${afterhours.theme} ${styles.page}`}>
        <Link
          to={`/organizations/${organizationId}/events`}
          className={styles.backLink}
        >
          ← Back to Events
        </Link>
        <AuthBanner
          tone="error"
          title="Event Not Found"
          message={
            eventQuery.error
              ? parseApiError(eventQuery.error).message
              : 'Event not found.'
          }
        />
      </section>
    );
  }

  return (
    <EventManageEditor
      organizationId={organizationId}
      event={eventQuery.data}
      orgSuspended={orgQuery.data.status === 'SUSPENDED'}
    />
  );
}
