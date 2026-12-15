import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { parseApiError } from '../../api/api-errors';
import { AuthBanner } from '../auth/components/AuthBanner';
import { createOrganization } from './organizations.api';
import {
  type CreateOrganizationFormValues,
  createOrganizationSchema,
  slugifyOrganizationName,
} from './organizations.schemas';
import afterhours from '../../styles/Afterhours.module.css';
import styles from './OrganizationManagement.module.css';

export function CreateOrganizationPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [slugEdited, setSlugEdited] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setValue,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<CreateOrganizationFormValues>({
    resolver: zodResolver(createOrganizationSchema),
    defaultValues: {
      name: '',
      slug: '',
      description: '',
    },
  });

  const nameField = register('name');
  const slugField = register('slug');

  async function onSubmit(values: CreateOrganizationFormValues) {
    setFormError(null);
    const trimmedDesc = values.description?.trim();

    try {
      const created = await createOrganization({
        name: values.name.trim(),
        slug: values.slug.trim().toLowerCase(),
        description: trimmedDesc && trimmedDesc.length > 0 ? trimmedDesc : null,
      });

      await queryClient.invalidateQueries({ queryKey: ['organizations'] });
      navigate(`/organizations/${created.id}`, { replace: true });
    } catch (error) {
      const parsed = parseApiError(error);
      if (parsed.code === 'SLUG_TAKEN') {
        setError('slug', {
          type: 'server',
          message: 'This URL slug is already taken.',
        });
      }
      for (const [field, messages] of Object.entries(parsed.fieldErrors)) {
        if (field === 'name' || field === 'slug' || field === 'description') {
          setError(field, { type: 'server', message: messages[0] });
        }
      }
      setFormError(parsed.message);
    }
  }

  return (
    <section className={`${afterhours.theme} ${styles.formShell}`}>
      <Link to="/organizations" className={styles.backLink}>
        ← Back to My Organizations
      </Link>

      <header className={styles.formHeading}>
        <span className={styles.kicker}>ORGANIZATION ONBOARDING</span>
        <h1 className={styles.title}>Create your organization</h1>
        <p className={styles.subtitle}>
          You will automatically become an Organization Admin for this
          workspace.
        </p>
      </header>

      <form
        onSubmit={handleSubmit(onSubmit)}
        className={`${styles.card} ${styles.formCard} ${styles.form}`}
        aria-busy={isSubmitting}
        noValidate
      >
        {formError ? <AuthBanner tone="error" message={formError} /> : null}

        <div className={styles.field}>
          <label htmlFor="org-name" className={styles.labelText}>
            Organization name <span className={styles.requiredMark}>*</span>
          </label>
          <input
            id="org-name"
            type="text"
            placeholder="e.g. Computer Science Society"
            disabled={isSubmitting}
            aria-invalid={errors.name ? 'true' : undefined}
            aria-describedby={errors.name ? 'org-name-error' : undefined}
            className={`${styles.input} ${errors.name ? styles.inputInvalid : ''}`}
            {...nameField}
            onChange={(event) => {
              void nameField.onChange(event);
              if (!slugEdited) {
                setValue('slug', slugifyOrganizationName(event.target.value), {
                  shouldValidate: false,
                });
              }
            }}
          />
          {errors.name ? (
            <span
              id="org-name-error"
              className={styles.fieldError}
              role="alert"
            >
              {errors.name.message}
            </span>
          ) : null}
        </div>

        <div className={styles.field}>
          <label htmlFor="org-slug" className={styles.labelText}>
            Public URL slug <span className={styles.requiredMark}>*</span>
          </label>
          <div
            className={`${styles.slugGroup} ${errors.slug ? styles.slugGroupInvalid : ''}`}
          >
            <span className={styles.slugPrefix}>eventora.pk/o/</span>
            <input
              id="org-slug"
              type="text"
              placeholder="computer-science-society"
              disabled={isSubmitting}
              aria-invalid={errors.slug ? 'true' : undefined}
              aria-describedby={
                errors.slug ? 'org-slug-help org-slug-error' : 'org-slug-help'
              }
              className={styles.slugInput}
              {...slugField}
              onChange={(event) => {
                void slugField.onChange(event);
                setSlugEdited(true);
              }}
            />
          </div>
          <span id="org-slug-help" className={styles.helperText}>
            Lowercase letters, digits, and single hyphens only (3–50 chars).
          </span>
          {errors.slug ? (
            <span
              id="org-slug-error"
              className={styles.fieldError}
              role="alert"
            >
              {errors.slug.message}
            </span>
          ) : null}
        </div>

        <div className={styles.field}>
          <label htmlFor="org-description" className={styles.labelText}>
            Description <span className={styles.optional}>(optional)</span>
          </label>
          <textarea
            id="org-description"
            rows={4}
            placeholder="Describe your society, club, or event organizer mission."
            disabled={isSubmitting}
            aria-invalid={errors.description ? 'true' : undefined}
            aria-describedby={
              errors.description ? 'org-description-error' : undefined
            }
            className={`${styles.textarea} ${errors.description ? styles.inputInvalid : ''}`}
            {...register('description')}
          />
          {errors.description ? (
            <span
              id="org-description-error"
              className={styles.fieldError}
              role="alert"
            >
              {errors.description.message}
            </span>
          ) : null}
        </div>

        <div className={styles.headerActions}>
          <button
            type="submit"
            disabled={isSubmitting}
            className={styles.primaryBtn}
          >
            {isSubmitting ? 'Creating organization…' : 'Create Organization'}
          </button>
          <Link to="/organizations" className={styles.secondaryBtn}>
            Cancel
          </Link>
        </div>
      </form>
    </section>
  );
}
