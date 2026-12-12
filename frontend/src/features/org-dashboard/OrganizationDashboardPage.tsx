import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { parseApiError } from '../../api/api-errors';
import {
  formatOrganizationRole,
  formatOrganizationStatus,
} from '../../utils/status-labels';
import { AuthBanner } from '../auth/components/AuthBanner';
import { formatPricePkr } from '../events/events.formatters';
import { fetchOrganizationStats } from './org-reports.api';
import {
  addOrganizationAdmin,
  fetchMyOrganizations,
  fetchOrganizationDetails,
  fetchOrganizationMembers,
} from './organizations.api';
import {
  type AddOrgAdminFormValues,
  addOrgAdminSchema,
} from './organizations.schemas';
import styles from './Organizations.module.css';

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-PK', {
    timeZone: 'Asia/Karachi',
    dateStyle: 'medium',
  });
}

export function OrganizationDashboardPage() {
  const { organizationId = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [membersPage, setMembersPage] = useState(1);
  const [addFeedback, setAddFeedback] = useState<{
    tone: 'success' | 'info' | 'error';
    message: string;
  } | null>(null);

  const myOrgsQuery = useQuery({
    queryKey: ['organizations', 'me', 1, 50],
    queryFn: () => fetchMyOrganizations(1, 50),
  });

  const orgQuery = useQuery({
    queryKey: ['organizations', 'detail', organizationId],
    queryFn: () => fetchOrganizationDetails(organizationId),
    enabled: Boolean(organizationId),
    retry: false,
  });

  const membersQuery = useQuery({
    queryKey: ['organizations', 'members', organizationId, membersPage, 20],
    queryFn: () => fetchOrganizationMembers(organizationId, membersPage, 20),
    enabled: Boolean(organizationId) && orgQuery.isSuccess,
  });

  const statsQuery = useQuery({
    queryKey: ['organizations', 'stats', organizationId],
    queryFn: () => fetchOrganizationStats(organizationId),
    enabled: Boolean(organizationId) && orgQuery.isSuccess,
    retry: false,
  });

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<AddOrgAdminFormValues>({
    resolver: zodResolver(addOrgAdminSchema),
    defaultValues: { email: '' },
  });

  async function onAddAdmin(values: AddOrgAdminFormValues) {
    setAddFeedback(null);
    const normalizedEmail = values.email.trim().toLowerCase();

    try {
      const result = await addOrganizationAdmin(organizationId, {
        email: normalizedEmail,
      });
      await queryClient.invalidateQueries({
        queryKey: ['organizations', 'members', organizationId],
      });
      reset();
      setAddFeedback({
        tone: result.created ? 'success' : 'info',
        message: result.created
          ? `Added ${result.member.user.name} (${result.member.user.email}) as Organization Admin.`
          : `${result.member.user.name} (${result.member.user.email}) is already an Organization Admin.`,
      });
    } catch (error) {
      const parsed = parseApiError(error);
      if (parsed.fieldErrors.email?.[0]) {
        setError('email', {
          type: 'server',
          message: parsed.fieldErrors.email[0],
        });
      }
      setAddFeedback({
        tone: 'error',
        message: parsed.message,
      });
    }
  }

  if (orgQuery.isLoading) {
    return <div className={styles.card}>Loading organization workspace…</div>;
  }

  if (orgQuery.isError) {
    return (
      <section className={styles.page}>
        <Link to="/organizations" className={styles.backLink}>
          ← Back to My Organizations
        </Link>
        <AuthBanner
          tone="error"
          title="Organization Unavailable"
          message={parseApiError(orgQuery.error).message}
        />
      </section>
    );
  }

  const org = orgQuery.data;
  if (!org) {
    return null;
  }

  const myOrgs = myOrgsQuery.data?.items ?? [];
  const members = membersQuery.data?.items ?? [];
  const membersMeta = membersQuery.data?.meta;
  const totalMemberPages = membersMeta
    ? Math.max(1, Math.ceil(membersMeta.total / membersMeta.limit))
    : 1;

  return (
    <section className={styles.page}>
      <div className={styles.headerRow}>
        <div>
          <Link to="/organizations" className={styles.backLink}>
            ← All Organizations
          </Link>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.75rem',
              flexWrap: 'wrap',
              marginTop: '0.5rem',
            }}
          >
            <h1 className={styles.title}>{org.name}</h1>
            <span
              className={
                org.status === 'ACTIVE'
                  ? styles.badgeActive
                  : styles.badgeSuspended
              }
            >
              {formatOrganizationStatus(org.status)}
            </span>
            <span className={styles.badgeRole}>
              {formatOrganizationRole(org.role)}
            </span>
          </div>
          <p className={styles.slugText}>/o/{org.slug}</p>
        </div>

        <Link to={`/o/${org.slug}`} className={styles.secondaryBtn}>
          View Public Page
        </Link>
      </div>

      <nav className={styles.workspaceToolbar} aria-label="Organization workspace actions">
        <div className={styles.workspaceActions}>
          <Link
            to={`/organizations/${org.id}/events`}
            className={styles.primaryBtn}
          >
            Manage Events
          </Link>
          {org.status === 'ACTIVE' ? (
            <Link
              to={`/organizations/${org.id}/events/new`}
              className={styles.secondaryBtn}
            >
              + Create Event
            </Link>
          ) : null}
          <Link
            to={`/organizations/${org.id}/orders/needs-review`}
            className={styles.secondaryBtn}
          >
            Needs-Review Orders
          </Link>
          <Link
            to={`/organizations/${org.id}/support`}
            className={styles.secondaryBtn}
          >
            Support Inbox
          </Link>
        </div>

        {myOrgs.length > 1 ? (
          <label className={styles.workspaceSwitch}>
            <span className={styles.labelText}>Workspace:</span>
            <select
              aria-label="Switch organization workspace"
              className={styles.select}
              value={org.id}
              onChange={(e) => {
                setMembersPage(1);
                setAddFeedback(null);
                navigate(`/organizations/${e.target.value}`);
              }}
            >
              {myOrgs.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </nav>

      {org.status === 'SUSPENDED' ? (
        <AuthBanner
          tone="warning"
          title="Organization Suspended"
          message="This organization is currently suspended by a Super Admin. Publishing, editing, and new ticket sales are blocked, while reading organization data and managing existing admin members remain available."
        />
      ) : null}

      <div className={styles.card}>
        <h2 className={styles.sectionTitle}>Organization Overview</h2>
        <p className={styles.descText}>
          {org.description || 'No description provided.'}
        </p>
        <div className={styles.badgeRow}>
          <span className={styles.slugText}>
            Created {formatDate(org.createdAt)}
          </span>
        </div>
      </div>

      <div className={styles.card}>
        <div>
          <h2 className={styles.sectionTitle}>Sales &amp; Attendance Statistics</h2>
          <p className={styles.helperText}>
            Aggregated across all events owned by {org.name}.
          </p>
        </div>
        {statsQuery.isError ? (
          <AuthBanner
            tone="error"
            message={parseApiError(statsQuery.error).message}
          />
        ) : statsQuery.data ? (
          <div className={styles.statGrid}>
            <div className={styles.statCell}>
              <div className={styles.helperText}>Events</div>
              <strong style={{ fontSize: '1.15rem' }}>
                {statsQuery.data.eventsCount}
              </strong>
            </div>
            <div className={styles.statCell}>
              <div className={styles.helperText}>Paid Revenue</div>
              <strong style={{ fontSize: '1.15rem' }}>
                {formatPricePkr(statsQuery.data.revenuePaisa)}
              </strong>
            </div>
            <div className={styles.statCell}>
              <div className={styles.helperText}>Tickets Sold</div>
              <strong style={{ fontSize: '1.15rem' }}>
                {statsQuery.data.ticketsSold}
              </strong>
            </div>
            <div className={styles.statCell}>
              <div className={styles.helperText}>Checked In / Valid</div>
              <strong style={{ fontSize: '1.15rem' }}>
                {statsQuery.data.checkedIn} / {statsQuery.data.validTickets}
              </strong>
            </div>
            <div className={styles.statCell}>
              <div className={styles.helperText}>Attendance Rate</div>
              <strong style={{ fontSize: '1.15rem' }}>
                {statsQuery.data.attendanceRate.toFixed(2)}%
              </strong>
            </div>
          </div>
        ) : (
          <p className={styles.descText}>Loading organization statistics…</p>
        )}
      </div>

      <div className={styles.twoCol}>
        <div className={styles.card}>
          <div className={styles.headerRow}>
            <div>
              <h2 className={styles.sectionTitle}>Organization Admins</h2>
              <p className={styles.helperText}>
                Admins with access to manage this organization workspace.
              </p>
            </div>
            {membersMeta ? (
              <span className={styles.badgeRole}>
                {membersMeta.total} total
              </span>
            ) : null}
          </div>

          {membersQuery.isError ? (
            <AuthBanner
              tone="error"
              message={parseApiError(membersQuery.error).message}
            />
          ) : membersQuery.isLoading ? (
            <p className={styles.descText}>Loading admin members…</p>
          ) : (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Email</th>
                    <th>Role</th>
                    <th>Added</th>
                  </tr>
                </thead>
                <tbody>
                  {members.map((member) => (
                    <tr key={member.user.id}>
                      <td>{member.user.name}</td>
                      <td className={styles.mono}>{member.user.email}</td>
                      <td>
                        <span className={styles.badgeRole}>
                          {formatOrganizationRole(member.role)}
                        </span>
                      </td>
                      <td className={styles.mono}>
                        {formatDate(member.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {membersMeta && membersMeta.total > membersMeta.limit ? (
            <div className={styles.pagination}>
              <span className={styles.slugText}>
                Page {membersMeta.page} of {totalMemberPages}
              </span>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  disabled={membersPage <= 1}
                  onClick={() => setMembersPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </button>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  disabled={membersPage >= totalMemberPages}
                  onClick={() =>
                    setMembersPage((p) => Math.min(totalMemberPages, p + 1))
                  }
                >
                  Next
                </button>
              </div>
            </div>
          ) : null}
        </div>

        <form
          onSubmit={handleSubmit(onAddAdmin)}
          className={`${styles.card} ${styles.form}`}
          noValidate
        >
          <div>
            <h2 className={styles.sectionTitle}>Add Organization Admin</h2>
            <p className={styles.helperText}>
              Enter the email of an existing, active Eventora account.
            </p>
          </div>

          {addFeedback ? (
            <AuthBanner
              tone={addFeedback.tone}
              message={addFeedback.message}
            />
          ) : null}

          <div className={styles.field}>
            <label htmlFor="add-admin-email" className={styles.labelText}>
              User email address
            </label>
            <input
              id="add-admin-email"
              type="email"
              placeholder="member@example.com"
              disabled={isSubmitting}
              aria-invalid={errors.email ? 'true' : undefined}
              className={`${styles.input} ${errors.email ? styles.inputInvalid : ''}`}
              {...register('email')}
            />
            {errors.email ? (
              <span className={styles.fieldError}>{errors.email.message}</span>
            ) : null}
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className={styles.primaryBtn}
          >
            {isSubmitting ? 'Adding admin…' : 'Add Admin'}
          </button>
        </form>
      </div>
    </section>
  );
}
