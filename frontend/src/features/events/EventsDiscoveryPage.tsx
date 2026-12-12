import { useQuery } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { parseApiError } from '../../api/api-errors';
import { AuthBanner } from '../auth/components/AuthBanner';
import { discoverPublicEvents } from './events.api';
import {
  EVENT_CATEGORIES,
  EVENT_CATEGORY_LABELS,
  localInputValueToIso,
} from './events.formatters';
import styles from './Events.module.css';
import type { EventCategory } from './events.types';
import { PublicEventCard } from './PublicEventCard';

function parseCategoryParam(value: string | null): EventCategory | '' {
  if (value && (EVENT_CATEGORIES as string[]).includes(value)) {
    return value as EventCategory;
  }
  return '';
}

export function EventsDiscoveryPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [searchInput, setSearchInput] = useState('');
  const [fromInput, setFromInput] = useState('');
  const [toInput, setToInput] = useState('');
  const selectedCategory = parseCategoryParam(searchParams.get('category'));
  const [appliedSearch, setAppliedSearch] = useState('');
  const [appliedFrom, setAppliedFrom] = useState('');
  const [appliedTo, setAppliedTo] = useState('');
  const [filterError, setFilterError] = useState<string | null>(null);
  const [page, setPage] = useState(1);

  const fromIso = appliedFrom ? localInputValueToIso(appliedFrom) : null;
  const toIso = appliedTo ? localInputValueToIso(appliedTo) : null;

  const eventsQuery = useQuery({
    queryKey: [
      'events',
      'public',
      {
        q: appliedSearch,
        category: selectedCategory,
        fromDate: fromIso,
        toDate: toIso,
        page,
      },
    ],
    queryFn: () =>
      discoverPublicEvents({
        q: appliedSearch || undefined,
        category: selectedCategory || undefined,
        fromDate: fromIso ?? undefined,
        toDate: toIso ?? undefined,
        page,
        limit: 12,
      }),
    retry: false,
  });

  function handleApplyFilters(e: FormEvent) {
    e.preventDefault();
    setFilterError(null);
    if (fromInput && toInput) {
      const s = new Date(fromInput);
      const end = new Date(toInput);
      if (s.getTime() > end.getTime()) {
        setFilterError('Start date filter cannot be later than end date.');
        return;
      }
    }
    setAppliedSearch(searchInput.trim());
    setAppliedFrom(fromInput);
    setAppliedTo(toInput);
    setPage(1);
  }

  function handleResetFilters() {
    setSearchInput('');
    setFromInput('');
    setToInput('');
    setAppliedSearch('');
    setAppliedFrom('');
    setAppliedTo('');
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete('category');
      return next;
    });
    setFilterError(null);
    setPage(1);
  }

  const events = eventsQuery.data?.items ?? [];
  const meta = eventsQuery.data?.meta;
  const totalPages = meta ? Math.max(1, Math.ceil(meta.total / meta.limit)) : 1;
  const hasFilters = Boolean(
    appliedSearch || selectedCategory || appliedFrom || appliedTo,
  );

  return (
    <section className={styles.page}>
      <div className={styles.headerRow}>
        <div>
          <span className={styles.kicker}>DISCOVER EVENTS</span>
          <h1 className={styles.title}>Upcoming Campus &amp; Community Events</h1>
          <p className={styles.subtitle}>
            Browse published events across student societies and organizers.
          </p>
        </div>
      </div>

      <form onSubmit={handleApplyFilters} className={styles.filterCard}>
        <div
          className={styles.categoryBar}
          role="group"
          aria-label="Filter by event category"
        >
          <button
            type="button"
            onClick={() => {
              setSearchParams((prev) => {
                const next = new URLSearchParams(prev);
                next.delete('category');
                return next;
              });
              setPage(1);
            }}
            className={`${styles.categoryChip} ${
              selectedCategory === '' ? styles.categoryChipActive : ''
            }`}
          >
            All Categories
          </button>
          {EVENT_CATEGORIES.map((category) => (
            <button
              key={category}
              type="button"
              onClick={() => {
                setSearchParams((prev) => {
                  const next = new URLSearchParams(prev);
                  next.set('category', category);
                  return next;
                });
                setPage(1);
              }}
              className={`${styles.categoryChip} ${
                selectedCategory === category ? styles.categoryChipActive : ''
              }`}
            >
              {EVENT_CATEGORY_LABELS[category]}
            </button>
          ))}
        </div>

        <div className={styles.filterGrid}>
          <div className={styles.field}>
            <label htmlFor="discover-q" className={styles.labelText}>
              Search by title
            </label>
            <input
              id="discover-q"
              type="search"
              maxLength={100}
              placeholder="e.g. Developer Summit"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className={styles.input}
            />
          </div>

          <div className={styles.field}>
            <label htmlFor="discover-from" className={styles.labelText}>
              From date
            </label>
            <input
              id="discover-from"
              type="datetime-local"
              value={fromInput}
              onChange={(e) => setFromInput(e.target.value)}
              className={styles.input}
            />
          </div>

          <div className={styles.field}>
            <label htmlFor="discover-to" className={styles.labelText}>
              Before date
            </label>
            <input
              id="discover-to"
              type="datetime-local"
              value={toInput}
              onChange={(e) => setToInput(e.target.value)}
              className={styles.input}
            />
          </div>

          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button type="submit" className={styles.primaryBtn}>
              Apply Filters
            </button>
            {hasFilters || searchInput || fromInput || toInput ? (
              <button
                type="button"
                onClick={handleResetFilters}
                className={styles.secondaryBtn}
              >
                Reset
              </button>
            ) : null}
          </div>
        </div>

        {filterError ? <AuthBanner tone="error" message={filterError} /> : null}
      </form>

      {eventsQuery.isError ? (
        <AuthBanner
          tone="error"
          title="Unable to Load Events"
          message={parseApiError(eventsQuery.error).message}
        />
      ) : eventsQuery.isLoading ? (
        <div className={styles.card}>Loading published events…</div>
      ) : events.length === 0 ? (
        <div className={styles.card}>
          <h2 className={styles.sectionTitle}>No Events Found</h2>
          <p className={styles.muted}>
            {hasFilters
              ? 'No published events match your current search or date filters.'
              : 'There are no upcoming published events listed right now.'}
          </p>
        </div>
      ) : (
        <>
          <div className={styles.eventGrid}>
            {events.map((event) => (
              <PublicEventCard key={event.id} event={event} />
            ))}
          </div>

          {meta && meta.total > meta.limit ? (
            <div className={styles.pagination}>
              <span className={styles.muted}>
                Showing page {meta.page} of {totalPages} ({meta.total} events)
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
        </>
      )}
    </section>
  );
}
