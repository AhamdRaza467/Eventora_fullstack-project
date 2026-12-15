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
import afterhours from '../../styles/Afterhours.module.css';
import styles from './PublicDiscovery.module.css';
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
    <section className={`${afterhours.theme} ${styles.page}`}>
      <header className={styles.discoveryHero}>
        <div>
          <span className={styles.kicker}>DISCOVER EVENTS</span>
          <h1 className={styles.title}>Explore events</h1>
          <p className={styles.subtitle}>
            Browse published events across student societies and organizers.
          </p>
        </div>
        <span className={styles.heroMark} aria-hidden="true">
          ✳
        </span>
      </header>

      <form
        onSubmit={handleApplyFilters}
        className={styles.filterCard}
        aria-label="Event search filters"
      >
        <div
          className={styles.categoryBar}
          role="group"
          aria-label="Filter by event category"
        >
          <button
            type="button"
            aria-pressed={selectedCategory === ''}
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
              aria-pressed={selectedCategory === category}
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
          <div className={`${styles.field} ${styles.searchField}`}>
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
              aria-describedby={
                filterError
                  ? 'discovery-date-help discovery-filter-error'
                  : 'discovery-date-help'
              }
              aria-invalid={filterError ? 'true' : undefined}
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
              aria-describedby={
                filterError
                  ? 'discovery-date-help discovery-filter-error'
                  : 'discovery-date-help'
              }
              aria-invalid={filterError ? 'true' : undefined}
              value={toInput}
              onChange={(e) => setToInput(e.target.value)}
              className={styles.input}
            />
          </div>
        </div>

        <div className={styles.filterFooter}>
          <p id="discovery-date-help" className={styles.helperText}>
            Filter dates use your device’s local time.
          </p>
          <div className={styles.filterActions}>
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

        {filterError ? (
          <div id="discovery-filter-error" className={styles.feedback}>
            <AuthBanner tone="error" message={filterError} />
          </div>
        ) : null}
      </form>

      <section
        className={styles.results}
        aria-label="Event results"
        aria-busy={eventsQuery.isFetching}
      >
        <div className={styles.sectionHeader}>
          <h2 className={styles.sectionTitle}>Event results</h2>
          {!eventsQuery.isLoading && !eventsQuery.isError && meta ? (
            <span className={styles.helperText} role="status">
              {meta.total} {meta.total === 1 ? 'event' : 'events'}
            </span>
          ) : null}
        </div>
        {eventsQuery.isError ? (
          <div className={styles.feedback}>
            <AuthBanner
              tone="error"
              title="Unable to Load Events"
              message={parseApiError(eventsQuery.error).message}
            />
          </div>
        ) : eventsQuery.isLoading ? (
          <div className={`${styles.card} ${styles.stateCard}`} role="status">
            Loading published events…
          </div>
        ) : events.length === 0 ? (
          <div className={`${styles.card} ${styles.stateCard}`} role="status">
            <span className={styles.stateMark} aria-hidden="true">
              ✳
            </span>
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
                <div className={styles.paginationActions}>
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
    </section>
  );
}
