import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { parseApiError } from '../../api/api-errors';
import { AuthBanner } from '../auth/components/AuthBanner';
import { PublicEventCard } from '../events/PublicEventCard';
import { fetchPublicOrganization } from './organizations.api';
import afterhours from '../../styles/Afterhours.module.css';
import styles from '../events/PublicDiscovery.module.css';

function getInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'OR';
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
  return `${words[0]![0] ?? ''}${words[1]![0] ?? ''}`.toUpperCase();
}

export function PublicOrganizationPage() {
  const { slug = '' } = useParams();

  const publicQuery = useQuery({
    queryKey: ['organizations', 'public', slug],
    queryFn: () => fetchPublicOrganization(slug, 1, 20),
    enabled: Boolean(slug),
    retry: false,
  });

  if (publicQuery.isLoading) {
    return (
      <section className={`${afterhours.theme} ${styles.page}`}>
        <div className={`${styles.card} ${styles.stateCard}`} role="status">
          Loading organization profile…
        </div>
      </section>
    );
  }

  if (publicQuery.isError) {
    return (
      <section className={`${afterhours.theme} ${styles.page}`}>
        <Link to="/" className={styles.backLink}>
          ← Back to Home
        </Link>
        <div className={styles.feedback}>
          <AuthBanner
            tone="error"
            title="Organization Not Found"
            message={parseApiError(publicQuery.error).message}
          />
        </div>
      </section>
    );
  }

  const org = publicQuery.data?.data.organization;
  const events = publicQuery.data?.data.events ?? [];

  if (!org) {
    return null;
  }

  return (
    <section className={`${afterhours.theme} ${styles.page}`}>
      <Link to="/" className={styles.backLink}>
        ← Back to Home
      </Link>
      <header className={styles.organizationHero}>
        <div className={styles.monogram} aria-hidden="true">
          {getInitials(org.name)}
        </div>
        <div className={styles.organizationInfo}>
          <span className={styles.kicker}>MEET THE ORGANIZER</span>
          <h1 className={styles.title}>{org.name}</h1>
          <p className={styles.slugText}>/o/{org.slug}</p>
          {org.description ? (
            <p className={styles.organizationDescription}>{org.description}</p>
          ) : null}
          <Link
            to={`/support?organizationId=${org.id}&title=${encodeURIComponent(org.name)}`}
            className={`${styles.secondaryBtn} ${styles.organizationContact}`}
          >
            Contact Organizer
          </Link>
        </div>
      </header>

      <section className={styles.results} aria-label="Organization events">
        <h2 className={styles.sectionTitle}>Published Events</h2>
        {events.length === 0 ? (
          <div className={`${styles.card} ${styles.stateCard}`} role="status">
            <span className={styles.stateMark} aria-hidden="true">
              ✳
            </span>
            <p className={styles.muted}>
              This organization has no upcoming published events listed right
              now.
            </p>
          </div>
        ) : (
          <div className={styles.eventGrid}>
            {events.map((ev) => (
              <PublicEventCard
                key={ev.id}
                event={ev}
                showOrganizationLink={false}
              />
            ))}
          </div>
        )}
      </section>
    </section>
  );
}
