import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { parseApiError } from '../../api/api-errors';
import { formatOrganizationStatus } from '../../utils/status-labels';
import afterhours from '../../styles/Afterhours.module.css';
import { AuthBanner } from '../auth/components/AuthBanner';
import { OrganizationLoading } from '../org-dashboard/OrganizationLoading';
import type { OrganizationStatus } from '../org-dashboard/organizations.types';
import {
  fetchAdminOrganizations,
  reactivateOrganization,
  suspendOrganization,
} from './admin.api';
import styles from './AdminOrganizations.module.css';

type FilterValue = 'ALL' | OrganizationStatus;

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-PK', {
    timeZone: 'Asia/Karachi',
    dateStyle: 'medium',
  });
}

export function AdminOrganizationsPage() {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<FilterValue>('ALL');
  const [page, setPage] = useState(1);
  const [actionFeedback, setActionFeedback] = useState<{
    tone: 'success' | 'error';
    message: string;
  } | null>(null);
  const [pendingOrgId, setPendingOrgId] = useState<string | null>(null);
  const limit = 20;

  const statusParam = filter === 'ALL' ? undefined : filter;

  const listQuery = useQuery({
    queryKey: ['admin', 'organizations', filter, page, limit],
    queryFn: () => fetchAdminOrganizations(page, limit, statusParam),
  });

  const statusMutation = useMutation({
    mutationFn: async (args: {
      id: string;
      action: 'suspend' | 'reactivate';
    }) => {
      setPendingOrgId(args.id);
      return args.action === 'suspend'
        ? suspendOrganization(args.id)
        : reactivateOrganization(args.id);
    },
    onSuccess: async (updated) => {
      setActionFeedback({
        tone: 'success',
        message: `Organization "${updated.name}" is now ${updated.status}.`,
      });
      await queryClient.invalidateQueries({
        queryKey: ['admin', 'organizations'],
      });
      await queryClient.invalidateQueries({ queryKey: ['organizations'] });
    },
    onError: (err) => {
      setActionFeedback({
        tone: 'error',
        message: parseApiError(err).message,
      });
    },
    onSettled: () => {
      setPendingOrgId(null);
    },
  });

  const items = listQuery.data?.items ?? [];
  const meta = listQuery.data?.meta;
  const totalPages = meta ? Math.max(1, Math.ceil(meta.total / meta.limit)) : 1;

  return (
    <section className={`${afterhours.theme} ${styles.page}`}>
      <header className={`${styles.headerRow} ${styles.pageHeading}`}>
        <div>
          <span className={styles.kicker}>
            SUPER ADMIN · PLATFORM MODERATION
          </span>
          <div className={styles.titleRow}>
            <h1 className={styles.title}>Platform Organizations</h1>
            {meta ? (
              <span className={styles.countPill}>{meta.total} IN RESULTS</span>
            ) : null}
          </div>
          <p className={styles.subtitle}>
            List, suspend, or reactivate organizations. Status changes preserve
            all historical orders and issued tickets.
          </p>
        </div>
      </header>
      <div
        className={styles.filterGroup}
        role="group"
        aria-label="Filter by status"
      >
        {(['ALL', 'ACTIVE', 'SUSPENDED'] as const).map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={filter === option}
            onClick={() => {
              setFilter(option);
              setPage(1);
              setActionFeedback(null);
            }}
            className={`${styles.filterBtn} ${filter === option ? styles.filterBtnActive : ''}`}
          >
            {option === 'ALL'
              ? 'All'
              : option === 'ACTIVE'
                ? 'Active'
                : 'Suspended'}
          </button>
        ))}
      </div>

      {actionFeedback ? (
        <AuthBanner
          tone={actionFeedback.tone}
          message={actionFeedback.message}
        />
      ) : null}

      {listQuery.isError ? (
        <AuthBanner
          tone="error"
          message={parseApiError(listQuery.error).message}
        />
      ) : null}

      <div className={styles.card}>
        {listQuery.isLoading ? (
          <div className={styles.loading}>
            <OrganizationLoading message="Loading organizations…" />
          </div>
        ) : items.length === 0 ? (
          <div className={styles.emptyState} role="status">
            No organizations match the selected filter.
          </div>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table} role="table">
              <caption className={styles.srOnly}>
                Platform organization results
              </caption>
              <thead role="rowgroup">
                <tr role="row">
                  <th scope="col" role="columnheader">
                    Organization
                  </th>
                  <th scope="col" role="columnheader">
                    Slug
                  </th>
                  <th scope="col" role="columnheader">
                    Status
                  </th>
                  <th scope="col" role="columnheader">
                    Events
                  </th>
                  <th scope="col" role="columnheader">
                    Created
                  </th>
                  <th scope="col" role="columnheader">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {items.map((org) => {
                  const isBusy = pendingOrgId === org.id;
                  return (
                    <tr key={org.id} role="row">
                      <td role="cell" data-label="Organization">
                        <strong>{org.name}</strong>
                      </td>
                      <td
                        className={styles.mono}
                        role="cell"
                        data-label="Public page"
                      >
                        <Link to={`/o/${org.slug}`}>/o/{org.slug}</Link>
                      </td>
                      <td role="cell" data-label="Status">
                        <span
                          className={
                            org.status === 'ACTIVE'
                              ? styles.badgeActive
                              : styles.badgeSuspended
                          }
                        >
                          {formatOrganizationStatus(org.status)}
                        </span>
                      </td>
                      <td
                        className={styles.mono}
                        role="cell"
                        data-label="Events"
                      >
                        {org.eventsCount}
                      </td>
                      <td
                        className={styles.mono}
                        role="cell"
                        data-label="Created"
                      >
                        {formatDate(org.createdAt)}
                      </td>
                      <td role="cell" data-label="Action">
                        {org.status === 'ACTIVE' ? (
                          <button
                            type="button"
                            className={styles.suspendBtn}
                            aria-label={`Suspend ${org.name}`}
                            aria-busy={isBusy}
                            disabled={isBusy}
                            onClick={() =>
                              statusMutation.mutate({
                                id: org.id,
                                action: 'suspend',
                              })
                            }
                          >
                            {isBusy ? 'Suspending…' : 'Suspend'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            className={styles.reactivateBtn}
                            aria-label={`Reactivate ${org.name}`}
                            aria-busy={isBusy}
                            disabled={isBusy}
                            onClick={() =>
                              statusMutation.mutate({
                                id: org.id,
                                action: 'reactivate',
                              })
                            }
                          >
                            {isBusy ? 'Reactivating…' : 'Reactivate'}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {meta && meta.total > meta.limit ? (
        <div className={styles.pagination}>
          <span className={styles.mono}>
            Page {meta.page} of {totalPages} ({meta.total} total)
          </span>
          <div className={styles.pageActions}>
            <button
              type="button"
              className={styles.pageBtn}
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </button>
            <button
              type="button"
              className={styles.pageBtn}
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
