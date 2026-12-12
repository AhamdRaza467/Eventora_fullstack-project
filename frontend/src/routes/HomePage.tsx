import { useQuery } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { parseApiError } from '../api/api-errors';
import { useAuth } from '../features/auth/auth-context';
import { AuthBanner } from '../features/auth/components/AuthBanner';
import { discoverPublicEvents } from '../features/events/events.api';
import {
  EVENT_CATEGORIES,
  EVENT_CATEGORY_LABELS,
} from '../features/events/events.formatters';
import type { EventCategory } from '../features/events/events.types';
import { PublicEventCard } from '../features/events/PublicEventCard';
import styles from './HomePage.module.css';

const CATEGORY_DESCRIPTIONS: Record<EventCategory, string> = {
  TECHNOLOGY: 'Developer summits, coding workshops, and product showcases.',
  SEMINAR: 'Guest lectures, panel discussions, and career talks.',
  SPORTS: 'Inter-department tournaments, athletics, and match days.',
  CONCERT: 'Live acoustic nights, society showcases, and music festivals.',
  COMPETITION: 'Hackathons, case challenges, robotics, and debate finals.',
};

const WORKFLOW_STEPS = [
  {
    step: '01 · DISCOVER',
    title: 'Find events and pick your tier',
    description:
      'Browse upcoming campus and society events by category or date, check live remaining capacity, and choose your ticket tier.',
  },
  {
    step: '02 · CHECKOUT',
    title: 'Lock ticket prices & verify payment',
    description:
      'Enter attendee names once, lock your PKR total for a 15-minute checkout window, and confirm payment securely server-side.',
  },
  {
    step: '03 · GATE ENTRY',
    title: 'Receive signed QR tickets',
    description:
      'Every ticket is issued with a unique cryptographically signed QR code verified online at the venue entrance.',
  },
] as const;

export function HomePage() {
  const navigate = useNavigate();
  const { status } = useAuth();
  const [orgSlugInput, setOrgSlugInput] = useState('');

  const featuredQuery = useQuery({
    queryKey: ['events', 'home-featured'],
    queryFn: () => discoverPublicEvents({ page: 1, limit: 6 }),
    retry: false,
  });

  const featuredEvents = featuredQuery.data?.items ?? [];

  const discoveredOrgs = Array.from(
    featuredEvents
      .reduce<
        Map<string, { id: string; name: string; slug: string; count: number }>
      >((acc, ev) => {
        const existing = acc.get(ev.organization.id);
        if (existing) {
          existing.count += 1;
        } else {
          acc.set(ev.organization.id, {
            id: ev.organization.id,
            name: ev.organization.name,
            slug: ev.organization.slug,
            count: 1,
          });
        }
        return acc;
      }, new Map())
      .values(),
  );

  function handleOrgLookup(event: FormEvent) {
    event.preventDefault();
    const normalizedSlug = orgSlugInput.trim().toLowerCase();
    if (!normalizedSlug) return;
    navigate(`/o/${encodeURIComponent(normalizedSlug)}`);
  }

  return (
    <div className={styles.page}>
      <section className={styles.hero}>
        <div className={styles.heroContent}>
          <span className={styles.kicker}>EVENTORA · CAMPUS &amp; COMMUNITY</span>
          <h1 className={styles.heroTitle}>
            Discover live events, book verified tickets, and walk straight in.
          </h1>
          <p className={styles.heroSubtitle}>
            From technical conferences and competitions to concerts and society
            seminars—explore upcoming events, reserve attendee seats in PKR, and
            manage your QR passes from one account.
          </p>
          <div className={styles.actions}>
            <Link to="/events" className={styles.primaryBtn}>
              Explore Events →
            </Link>
            {status === 'authenticated' ? (
              <>
                <Link to="/tickets" className={styles.secondaryBtn}>
                  My Tickets
                </Link>
                <Link to="/organizations" className={styles.secondaryBtn}>
                  Host an Event
                </Link>
              </>
            ) : (
              <Link to="/register" className={styles.secondaryBtn}>
                Create Free Account
              </Link>
            )}
          </div>
        </div>

        <aside className={styles.heroAside} aria-label="Platform highlights">
          <h2 className={styles.asideHeading}>Built for clear ticketing</h2>
          <ul className={styles.highlightList}>
            <li className={styles.highlightItem}>
              <span className={styles.highlightTag}>PKR</span>
              <p className={styles.highlightText}>
                Locked order totals calculated server-side with per-attendee
                names and transparent tier availability.
              </p>
            </li>
            <li className={styles.highlightItem}>
              <span className={styles.highlightTag}>QR</span>
              <p className={styles.highlightText}>
                One unique signed QR credential per ticket with instant online
                single-use check-in at event doors.
              </p>
            </li>
            <li className={styles.highlightItem}>
              <span className={styles.highlightTag}>ORG</span>
              <p className={styles.highlightText}>
                Dedicated society pages, scanner teams, attendee reports, and
                direct customer support threads.
              </p>
            </li>
          </ul>
        </aside>
      </section>

      <section className={styles.section} aria-labelledby="featured-events-heading">
        <div className={styles.sectionHeader}>
          <div>
            <span className={styles.kicker}>UPCOMING SCHEDULE</span>
            <h2 id="featured-events-heading" className={styles.sectionTitle}>
              Featured &amp; Upcoming Events
            </h2>
            <p className={styles.sectionSubtitle}>
              Live published events open for discovery and ticket checkout.
            </p>
          </div>
          <Link to="/events" className={styles.sectionLink}>
            Browse all events →
          </Link>
        </div>

        {featuredQuery.isLoading ? (
          <div className={styles.eventGrid} aria-busy="true">
            <div className={styles.skeletonCard}>Loading upcoming events…</div>
            <div className={styles.skeletonCard}>Loading event schedule…</div>
            <div className={styles.skeletonCard}>Loading ticket tiers…</div>
          </div>
        ) : featuredQuery.isError ? (
          <AuthBanner
            tone="error"
            title="Could Not Load Upcoming Events"
            message={parseApiError(featuredQuery.error).message}
            action={
              <button
                type="button"
                onClick={() => void featuredQuery.refetch()}
                className={styles.secondaryBtn}
              >
                Try Again
              </button>
            }
          />
        ) : featuredEvents.length === 0 ? (
          <div className={styles.emptyCard}>
            <h3 className={styles.asideHeading}>No Upcoming Events Published Yet</h3>
            <p className={styles.highlightText}>
              Organizers have not published upcoming events yet. Check the
              events directory later or publish an event from your organization
              dashboard.
            </p>
            <div className={styles.actions}>
              <Link to="/events" className={styles.secondaryBtn}>
                Open Events Directory
              </Link>
              <Link
                to={status === 'authenticated' ? '/organizations/new' : '/register'}
                className={styles.primaryBtn}
              >
                {status === 'authenticated'
                  ? 'Create Organization'
                  : 'Register as Organizer'}
              </Link>
            </div>
          </div>
        ) : (
          <div className={styles.eventGrid}>
            {featuredEvents.map((ev) => (
              <PublicEventCard key={ev.id} event={ev} />
            ))}
          </div>
        )}
      </section>

      <section className={styles.section} aria-labelledby="categories-heading">
        <div className={styles.sectionHeader}>
          <div>
            <span className={styles.kicker}>BROWSE BY TOPIC</span>
            <h2 id="categories-heading" className={styles.sectionTitle}>
              Explore Event Categories
            </h2>
            <p className={styles.sectionSubtitle}>
              Jump straight into upcoming sessions, matches, concerts, and
              competitions.
            </p>
          </div>
        </div>

        <div className={styles.categoryGrid}>
          {EVENT_CATEGORIES.map((category) => (
            <Link
              key={category}
              to={`/events?category=${category}`}
              className={styles.categoryCard}
            >
              <span className={styles.categoryCode}>{category}</span>
              <h3 className={styles.categoryName}>
                {EVENT_CATEGORY_LABELS[category]}
              </h3>
              <p className={styles.categoryDesc}>
                {CATEGORY_DESCRIPTIONS[category]}
              </p>
            </Link>
          ))}
        </div>
      </section>

      <section className={styles.section} aria-labelledby="how-it-works-heading">
        <div className={styles.sectionHeader}>
          <div>
            <span className={styles.kicker}>SIMPLE WORKFLOW</span>
            <h2 id="how-it-works-heading" className={styles.sectionTitle}>
              How Eventora Works
            </h2>
          </div>
        </div>

        <div className={styles.stepsGrid}>
          {WORKFLOW_STEPS.map((item) => (
            <article key={item.step} className={styles.stepCard}>
              <span className={styles.stepNumber}>{item.step}</span>
              <h3 className={styles.stepTitle}>{item.title}</h3>
              <p className={styles.stepBody}>{item.description}</p>
            </article>
          ))}
        </div>
      </section>

      <section className={styles.section} aria-labelledby="org-discovery-heading">
        <div className={styles.orgBanner}>
          <div className={styles.orgTopRow}>
            <div>
              <span className={styles.kicker}>HOSTING ORGANIZATIONS</span>
              <h2 id="org-discovery-heading" className={styles.sectionTitle}>
                Discover Societies &amp; Organizers
              </h2>
              <p className={styles.sectionSubtitle}>
                Visit an organization’s public page to view its published
                schedule, contact support, or manage events for your own group.
              </p>
            </div>

            <form
              onSubmit={handleOrgLookup}
              className={styles.orgLookupForm}
              aria-label="Open an organization public page by slug"
            >
              <input
                type="text"
                value={orgSlugInput}
                onChange={(e) => setOrgSlugInput(e.target.value)}
                placeholder="Enter organization slug (e.g. acm-au)"
                aria-label="Organization slug"
                className={styles.lookupInput}
              />
              <button type="submit" className={styles.secondaryBtn}>
                Visit Page
              </button>
              <Link
                to={status === 'authenticated' ? '/organizations' : '/register'}
                className={styles.primaryBtn}
              >
                {status === 'authenticated'
                  ? 'My Organizations'
                  : 'Launch an Organization'}
              </Link>
            </form>
          </div>

          {discoveredOrgs.length > 0 ? (
            <div className={styles.orgGrid}>
              {discoveredOrgs.map((org) => (
                <Link key={org.id} to={`/o/${org.slug}`} className={styles.orgCard}>
                  <span className={styles.orgName}>{org.name}</span>
                  <span className={styles.orgMeta}>
                    /o/{org.slug} · {org.count}{' '}
                    {org.count === 1 ? 'upcoming event' : 'upcoming events'}
                  </span>
                </Link>
              ))}
            </div>
          ) : !featuredQuery.isLoading && !featuredQuery.isError ? (
            <p className={styles.highlightText}>
              Featured host cards appear automatically here as soon as
              organizations publish upcoming events. You can still visit any
              organization directly above using its public slug.
            </p>
          ) : null}
        </div>
      </section>
    </div>
  );
}
