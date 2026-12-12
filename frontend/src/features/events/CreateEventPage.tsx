import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { parseApiError } from '../../api/api-errors';
import { AuthBanner } from '../auth/components/AuthBanner';
import { fetchOrganizationDetails } from '../org-dashboard/organizations.api';
import { createOrgEvent } from './events.api';
import {
  EVENT_CATEGORIES,
  EVENT_CATEGORY_LABELS,
  localInputValueToIso,
} from './events.formatters';
import { type EventFormValues, eventFormSchema } from './events.schemas';
import styles from './Events.module.css';

export function CreateEventPage() {
  const { organizationId = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);

  const orgQuery = useQuery({
    queryKey: ['organizations', 'detail', organizationId],
    queryFn: () => fetchOrganizationDetails(organizationId),
    enabled: Boolean(organizationId),
    retry: false,
  });

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<EventFormValues>({
    resolver: zodResolver(eventFormSchema),
    defaultValues: {
      title: '',
      category: 'TECHNOLOGY',
      description: '',
      venue: '',
      startTime: '',
      endTime: '',
      capacity: 100,
      coverImageUrl: '',
    },
  });

  async function onSubmit(values: EventFormValues) {
    setFormError(null);
    const startIso = localInputValueToIso(values.startTime);
    const endIso = localInputValueToIso(values.endTime);

    if (!startIso || !endIso) {
      setFormError('Please provide valid start and end timestamps.');
      return;
    }

    try {
      const created = await createOrgEvent(organizationId, {
        title: values.title.trim(),
        category: values.category,
        description: values.description.trim(),
        venue: values.venue.trim(),
        startTime: startIso,
        endTime: endIso,
        capacity: values.capacity,
        coverImageUrl: values.coverImageUrl.trim() || null,
      });

      await queryClient.invalidateQueries({
        queryKey: ['organizations', organizationId, 'events'],
      });
      navigate(`/organizations/${organizationId}/events/${created.id}`, {
        replace: true,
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
      setFormError(parsed.message);
    }
  }

  if (orgQuery.isLoading) {
    return <div className={styles.card}>Loading organization…</div>;
  }

  if (orgQuery.isError || !orgQuery.data) {
    return (
      <section className={styles.formShell}>
        <Link to="/organizations" className={styles.backLink}>
          ← Back to Organizations
        </Link>
        <AuthBanner
          tone="error"
          message={
            orgQuery.error
              ? parseApiError(orgQuery.error).message
              : 'Organization not found.'
          }
        />
      </section>
    );
  }

  const org = orgQuery.data;
  const isSuspended = org.status === 'SUSPENDED';

  return (
    <section className={styles.formShell}>
      <Link
        to={`/organizations/${organizationId}/events`}
        className={styles.backLink}
      >
        ← Back to {org.name} Events
      </Link>

      <div>
        <span className={styles.kicker}>NEW DRAFT EVENT</span>
        <h1 className={styles.title}>Create Event</h1>
        <p className={styles.subtitle}>
          Start with a draft for {org.name}. Once saved, add ticket tiers and
          publish when ready.
        </p>
      </div>

      {isSuspended ? (
        <AuthBanner
          tone="warning"
          title="Organization Suspended"
          message="Suspended organizations cannot create new events."
        />
      ) : null}

      <form
        onSubmit={handleSubmit(onSubmit)}
        className={`${styles.card} ${styles.form}`}
        noValidate
      >
        {formError ? <AuthBanner tone="error" message={formError} /> : null}

        <div className={styles.twoCol}>
          <div className={styles.field}>
            <label htmlFor="ev-title" className={styles.labelText}>
              Event title <span className={styles.requiredMark}>*</span>
            </label>
            <input
              id="ev-title"
              type="text"
              placeholder="Developer Summit 2027"
              disabled={isSubmitting || isSuspended}
              aria-invalid={errors.title ? 'true' : undefined}
              className={`${styles.input} ${errors.title ? styles.inputInvalid : ''}`}
              {...register('title')}
            />
            {errors.title ? (
              <span className={styles.fieldError}>{errors.title.message}</span>
            ) : null}
          </div>

          <div className={styles.field}>
            <label htmlFor="ev-category" className={styles.labelText}>
              Category <span className={styles.requiredMark}>*</span>
            </label>
            <select
              id="ev-category"
              disabled={isSubmitting || isSuspended}
              className={styles.select}
              {...register('category')}
            >
              {EVENT_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {EVENT_CATEGORY_LABELS[cat]}
                </option>
              ))}
            </select>
            {errors.category ? (
              <span className={styles.fieldError}>
                {errors.category.message}
              </span>
            ) : null}
          </div>
        </div>

        <div className={styles.twoCol}>
          <div className={styles.field}>
            <label htmlFor="ev-venue" className={styles.labelText}>
              Venue <span className={styles.requiredMark}>*</span>
            </label>
            <input
              id="ev-venue"
              type="text"
              placeholder="Air University Main Auditorium"
              disabled={isSubmitting || isSuspended}
              aria-invalid={errors.venue ? 'true' : undefined}
              className={`${styles.input} ${errors.venue ? styles.inputInvalid : ''}`}
              {...register('venue')}
            />
            {errors.venue ? (
              <span className={styles.fieldError}>{errors.venue.message}</span>
            ) : null}
          </div>

          <div className={styles.field}>
            <label htmlFor="ev-capacity" className={styles.labelText}>
              Total capacity <span className={styles.requiredMark}>*</span>
            </label>
            <input
              id="ev-capacity"
              type="number"
              min={1}
              max={5000}
              disabled={isSubmitting || isSuspended}
              aria-invalid={errors.capacity ? 'true' : undefined}
              className={`${styles.input} ${errors.capacity ? styles.inputInvalid : ''}`}
              {...register('capacity', { valueAsNumber: true })}
            />
            {errors.capacity ? (
              <span className={styles.fieldError}>
                {errors.capacity.message}
              </span>
            ) : null}
          </div>
        </div>

        <div className={styles.twoCol}>
          <div className={styles.field}>
            <label htmlFor="ev-start" className={styles.labelText}>
              Start date &amp; time <span className={styles.requiredMark}>*</span>
            </label>
            <input
              id="ev-start"
              type="datetime-local"
              disabled={isSubmitting || isSuspended}
              aria-invalid={errors.startTime ? 'true' : undefined}
              className={`${styles.input} ${errors.startTime ? styles.inputInvalid : ''}`}
              {...register('startTime')}
            />
            {errors.startTime ? (
              <span className={styles.fieldError}>
                {errors.startTime.message}
              </span>
            ) : null}
          </div>

          <div className={styles.field}>
            <label htmlFor="ev-end" className={styles.labelText}>
              End date &amp; time <span className={styles.requiredMark}>*</span>
            </label>
            <input
              id="ev-end"
              type="datetime-local"
              disabled={isSubmitting || isSuspended}
              aria-invalid={errors.endTime ? 'true' : undefined}
              className={`${styles.input} ${errors.endTime ? styles.inputInvalid : ''}`}
              {...register('endTime')}
            />
            {errors.endTime ? (
              <span className={styles.fieldError}>{errors.endTime.message}</span>
            ) : null}
          </div>
        </div>

        <div className={styles.field}>
          <label htmlFor="ev-cover" className={styles.labelText}>
            Cover image URL <span className={styles.helperText}>(optional, https://)</span>
          </label>
          <input
            id="ev-cover"
            type="url"
            placeholder="https://example.com/event-cover.jpg"
            disabled={isSubmitting || isSuspended}
            aria-invalid={errors.coverImageUrl ? 'true' : undefined}
            className={`${styles.input} ${errors.coverImageUrl ? styles.inputInvalid : ''}`}
            {...register('coverImageUrl')}
          />
          {errors.coverImageUrl ? (
            <span className={styles.fieldError}>
              {errors.coverImageUrl.message}
            </span>
          ) : null}
        </div>

        <div className={styles.field}>
          <label htmlFor="ev-desc" className={styles.labelText}>
            Description <span className={styles.requiredMark}>*</span>
          </label>
          <textarea
            id="ev-desc"
            rows={5}
            placeholder="Share event highlights, agenda, and attendee instructions."
            disabled={isSubmitting || isSuspended}
            aria-invalid={errors.description ? 'true' : undefined}
            className={`${styles.textarea} ${errors.description ? styles.inputInvalid : ''}`}
            {...register('description')}
          />
          {errors.description ? (
            <span className={styles.fieldError}>
              {errors.description.message}
            </span>
          ) : null}
        </div>

        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
          <button
            type="submit"
            disabled={isSubmitting || isSuspended}
            className={styles.primaryBtn}
          >
            {isSubmitting ? 'Creating draft…' : 'Create Draft Event'}
          </button>
          <Link
            to={`/organizations/${organizationId}/events`}
            className={styles.secondaryBtn}
          >
            Cancel
          </Link>
        </div>
      </form>
    </section>
  );
}
