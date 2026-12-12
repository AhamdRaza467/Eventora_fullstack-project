import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { parseApiError } from '../../api/api-errors';
import {
  formatOrganizationRole,
  formatOrganizationStatus,
} from '../../utils/status-labels';
import { AuthBanner } from '../auth/components/AuthBanner';
import { fetchMyOrganizations } from './organizations.api';
import styles from './Organizations.module.css';

export function OrganizationsPage() {
  const [page, setPage] = useState(1);
  const limit = 20;

  const orgsQuery = useQuery({
    queryKey: ['organizations', 'me', page, limit],
    queryFn: () => fetchMyOrganizations(page, limit),
  });

  const items = orgsQuery.data?.items ?? [];
  const meta = orgsQuery.data?.meta;
  const totalPages = meta ? Math.max(1, Math.ceil(meta.total / meta.limit)) : 1;

  return (
    <section className={styles.page}>
      <div className={styles.headerRow}>
        <div>
          <span className={styles.kicker}>ORGANIZATION WORKSPACE</span>
          <h1 className={styles.title}>My Organizations</h1>
          <p className={styles.subtitle}>
            Select an organization workspace to manage admins, or create a new
            organization.
          </p>
        </div>

        <Link to="/organizations/new" className={styles.primaryBtn}>
          Create Organization
        </Link>
      </div>

      {orgsQuery.isError ? (
        <AuthBanner
          tone="error"
          message={parseApiError(orgsQuery.error).message}
        />
      ) : null}

      {orgsQuery.isLoading ? (
        <div className={styles.card}>Loading your organizations…</div>
      ) : items.length === 0 ? (
        <div className={styles.card}>
          <h2 className={styles.sectionTitle}>No organizations yet</h2>
          <p className={styles.descText}>
            Any active Eventora account can launch an organization and
            automatically becomes its Organization Admin.
          </p>
          <div>
            <Link to="/organizations/new" className={styles.primaryBtn}>
              Create your first organization
            </Link>
          </div>
        </div>
      ) : (
        <div className={styles.orgGrid}>
          {items.map((org) => (
            <article key={org.id} className={styles.orgCard}>
              <div className={styles.orgCardTop}>
                <div className={styles.orgNameRow}>
                  <h2 className={styles.orgName}>{org.name}</h2>
                  <span
                    className={
                      org.status === 'ACTIVE'
                        ? styles.badgeActive
                        : styles.badgeSuspended
                    }
                  >
                    {formatOrganizationStatus(org.status)}
                  </span>
                </div>
                <span className={styles.slugText}>/o/{org.slug}</span>
                {org.description ? (
                  <p className={styles.descText}>{org.description}</p>
                ) : null}
                <div className={styles.badgeRow}>
                  <span className={styles.badgeRole}>
                    {formatOrganizationRole(org.role)}
                  </span>
                </div>
              </div>

              <div className={styles.cardActions}>
                <Link
                  to={`/organizations/${org.id}`}
                  className={styles.primaryBtn}
                >
                  Open Workspace
                </Link>
                <Link
                  to={`/o/${org.slug}`}
                  className={styles.secondaryBtn}
                >
                  Public Page
                </Link>
              </div>
            </article>
          ))}
        </div>
      )}

      {meta && meta.total > meta.limit ? (
        <div className={styles.pagination}>
          <span className={styles.slugText}>
            Page {meta.page} of {totalPages} ({meta.total} total)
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
    </section>
  );
}
