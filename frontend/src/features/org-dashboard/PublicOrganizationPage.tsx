import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { parseApiError } from '../../api/api-errors';
import { AuthBanner } from '../auth/components/AuthBanner';
import { PublicEventCard } from '../events/PublicEventCard';
import { fetchPublicOrganization } from './organizations.api';
import styles from './Organizations.module.css';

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
    return <div className={styles.card}>Loading organization profile…</div>;
  }

  if (publicQuery.isError) {
    return (
      <section className={styles.page}>
        <Link to="/" className={styles.backLink}>
          ← Back to Home
        </Link>
        <AuthBanner
          tone="error"
          title="Organization Not Found"
          message={parseApiError(publicQuery.error).message}
        />
      </section>
    );
  }

  const org = publicQuery.data?.data.organization;
  const events = publicQuery.data?.data.events ?? [];

  if (!org) {
    return null;
  }

  return (
    <section className={styles.page}>
      <div className={styles.publicHero}>
        <div className={styles.monogram} aria-hidden="true">
          {getInitials(org.name)}
        </div>
        <div style={{ flex: 1, minWidth: '220px' }}>
          <h1 className={styles.title}>{org.name}</h1>
          <p className={styles.slugText}>/o/{org.slug}</p>
          {org.description ? (
            <p className={styles.descText} style={{ marginTop: '0.5rem' }}>
              {org.description}
            </p>
          ) : null}
        </div>
        <Link
          to={`/support?organizationId=${org.id}&title=${encodeURIComponent(org.name)}`}
          className={styles.secondaryBtn}
        >
          Contact Organizer
        </Link>
      </div>

      <div className={styles.card}>
        <h2 className={styles.sectionTitle}>Published Events</h2>
        {events.length === 0 ? (
          <p className={styles.descText}>
            This organization has no upcoming published events listed right now.
          </p>
        ) : (
          <div className={styles.orgGrid}>
            {events.map((ev) => (
              <PublicEventCard
                key={ev.id}
                event={ev}
                showOrganizationLink={false}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
