import { z } from 'zod';
import { EVENT_CATEGORIES } from './events.formatters';
import type { EventCategory } from './events.types';

const HTTPS_URL_REGEX = /^https:\/\/[^\s]+$/;

export const eventFormSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(3, 'Title must be at least 3 characters.')
      .max(150, 'Title must be at most 150 characters.'),
    category: z.enum(EVENT_CATEGORIES as [EventCategory, ...EventCategory[]]),
    description: z
      .string()
      .trim()
      .min(1, 'Description is required.')
      .max(5000, 'Description must be at most 5,000 characters.'),
    venue: z
      .string()
      .trim()
      .min(1, 'Venue is required.')
      .max(200, 'Venue must be at most 200 characters.'),
    startTime: z.string().trim().min(1, 'Start date and time are required.'),
    endTime: z.string().trim().min(1, 'End date and time are required.'),
    capacity: z
      .number({ error: 'Capacity must be a whole number.' })
      .int('Capacity must be a whole number.')
      .min(1, 'Capacity must be at least 1.')
      .max(5000, 'Capacity cannot exceed 5,000.'),
    coverImageUrl: z
      .string()
      .trim()
      .max(500, 'Cover image URL must be at most 500 characters.')
      .refine(
        (val) => val.length === 0 || HTTPS_URL_REGEX.test(val),
        'Cover image URL must start with https:// and contain no spaces.',
      ),
  })
  .refine(
    (data) => {
      const s = new Date(data.startTime);
      const e = new Date(data.endTime);
      return (
        !Number.isNaN(s.getTime()) &&
        !Number.isNaN(e.getTime()) &&
        e.getTime() > s.getTime()
      );
    },
    {
      path: ['endTime'],
      message: 'End time must be later than start time.',
    },
  );

export type EventFormValues = z.infer<typeof eventFormSchema>;

export const ticketTypeFormSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Ticket type name is required.')
      .max(80, 'Name must be at most 80 characters.'),
    pricePkr: z
      .number({ error: 'Price must be a valid amount in PKR.' })
      .positive('Price must be greater than PKR 0.')
      .max(1_000_000, 'Price cannot exceed PKR 1,000,000.')
      .refine(
        (val) => Math.round(val * 100) >= 1,
        'Price must be at least 1 paisa (PKR 0.01).',
      ),
    quantity: z
      .number({ error: 'Quantity must be a whole number.' })
      .int('Quantity must be a whole number.')
      .min(1, 'Quantity must be at least 1.')
      .max(5000, 'Quantity cannot exceed 5,000.'),
    salesStartAt: z.string().trim(),
    salesEndAt: z.string().trim(),
  })
  .refine(
    (data) => {
      if (!data.salesStartAt || !data.salesEndAt) return true;
      const s = new Date(data.salesStartAt);
      const e = new Date(data.salesEndAt);
      return (
        !Number.isNaN(s.getTime()) &&
        !Number.isNaN(e.getTime()) &&
        e.getTime() > s.getTime()
      );
    },
    {
      path: ['salesEndAt'],
      message: 'Sales end time must be later than sales start time.',
    },
  );

export type TicketTypeFormValues = z.infer<typeof ticketTypeFormSchema>;
