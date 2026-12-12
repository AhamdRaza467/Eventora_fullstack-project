import { z } from 'zod';

export const ORG_SLUG_REGEX = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export function slugifyOrganizationName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);
}

export const createOrganizationSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Organization name must be at least 2 characters.')
    .max(120, 'Organization name must be at most 120 characters.'),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(3, 'Slug must be at least 3 characters.')
    .max(50, 'Slug must be at most 50 characters.')
    .regex(
      ORG_SLUG_REGEX,
      'Use lowercase letters, numbers, and single hyphens only.',
    ),
  description: z
    .string()
    .trim()
    .max(2000, 'Description must be at most 2000 characters.')
    .optional()
    .or(z.literal('')),
});

export type CreateOrganizationFormValues = z.infer<
  typeof createOrganizationSchema
>;

export const addOrgAdminSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'Email address is required.')
    .max(255, 'Email address must be at most 255 characters.')
    .pipe(z.email('Enter a valid email address.')),
});

export type AddOrgAdminFormValues = z.infer<typeof addOrgAdminSchema>;
