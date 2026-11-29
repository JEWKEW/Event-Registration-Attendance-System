import { z } from 'zod';
import { EventCategory } from '@prisma/client';

export const createEventSchema = z
  .object({
    title: z
      .string({ required_error: 'title is required' })
      .trim()
      .min(3, 'title must be at least 3 characters')
      .max(120, 'title must be at most 120 characters'),
    description: z
      .string()
      .max(2000, 'description must be at most 2000 characters')
      .default(''),
    category: z.nativeEnum(EventCategory, {
      errorMap: () => ({ message: 'Invalid event category' })
    }),
    location: z
      .string({ required_error: 'location is required' })
      .trim()
      .min(1, 'location is required')
      .max(200, 'location must be at most 200 characters'),
    startAt: z.string({ required_error: 'startAt is required' }).datetime({ offset: true }),
    endAt: z.string({ required_error: 'endAt is required' }).datetime({ offset: true }),
    registrationDeadline: z
      .string({ required_error: 'registrationDeadline is required' })
      .datetime({ offset: true }),
    capacity: z
      .number({ required_error: 'capacity is required' })
      .int('capacity must be an integer')
      .min(1, 'capacity must be between 1 and 1000')
      .max(1000, 'capacity must be between 1 and 1000'),
    publish: z.boolean().optional().default(true)
  })
  .strict();

export const emptyStrictBodySchema = z.object({}).strict();

export const updateEventSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(3, 'title must be at least 3 characters')
      .max(120, 'title must be at most 120 characters')
      .optional(),
    description: z
      .string()
      .max(2000, 'description must be at most 2000 characters')
      .optional(),
    category: z
      .nativeEnum(EventCategory, {
        errorMap: () => ({ message: 'Invalid event category' })
      })
      .optional(),
    location: z
      .string()
      .trim()
      .min(1, 'location is required')
      .max(200, 'location must be at most 200 characters')
      .optional(),
    startAt: z.string().datetime({ offset: true }).optional(),
    endAt: z.string().datetime({ offset: true }).optional(),
    registrationDeadline: z.string().datetime({ offset: true }).optional(),
    capacity: z
      .number()
      .int('capacity must be an integer')
      .min(1, 'capacity must be between 1 and 1000')
      .max(1000, 'capacity must be between 1 and 1000')
      .optional()
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one updatable field is required'
  });

export type CreateEventInput = z.infer<typeof createEventSchema>;
export type UpdateEventInput = z.infer<typeof updateEventSchema>;

export const cancelEventSchema = z
  .object({
    reason: z
      .string({ required_error: 'reason is required' })
      .trim()
      .min(1, 'reason must be between 1 and 500 characters')
      .max(500, 'reason must be between 1 and 500 characters')
  })
  .strict();
export type CancelEventInput = z.infer<typeof cancelEventSchema>;

const DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_DATETIME_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

export function parseBangkokDateBound(raw: string, bound: 'from' | 'to'): Date | null {
  const dateOnly = DATE_ONLY_REGEX.exec(raw);
  if (dateOnly) {
    const year = Number(dateOnly[1]);
    const month = Number(dateOnly[2]);
    const day = Number(dateOnly[3]);
    const check = new Date(Date.UTC(year, month - 1, day));
    if (
      check.getUTCFullYear() !== year ||
      check.getUTCMonth() + 1 !== month ||
      check.getUTCDate() !== day
    ) {
      return null;
    }
    const suffix = bound === 'from' ? 'T00:00:00.000+07:00' : 'T23:59:59.999+07:00';
    return new Date(`${raw}${suffix}`);
  }

  if (ISO_DATETIME_REGEX.test(raw)) {
    const parsed = new Date(raw);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  return null;
}

const optionalTrimmedQuery = (val: unknown) => {
  if (typeof val === 'string' && val.trim() === '') return undefined;
  return val;
};

export const listEventsQuerySchema = z
  .object({
    q: z.preprocess(
      optionalTrimmedQuery,
      z.string().trim().min(1).max(100, 'q must be at most 100 characters').optional()
    ),
    category: z.preprocess(
      optionalTrimmedQuery,
      z
        .nativeEnum(EventCategory, {
          errorMap: () => ({ message: 'Invalid event category' })
        })
        .optional()
    ),
    from: z.preprocess(optionalTrimmedQuery, z.string().optional()),
    to: z.preprocess(optionalTrimmedQuery, z.string().optional())
  })
  .strict()
  .superRefine((data, ctx) => {
    let fromDate: Date | null = null;
    let toDate: Date | null = null;

    if (data.from !== undefined) {
      fromDate = parseBangkokDateBound(data.from, 'from');
      if (!fromDate) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['from'],
          message: 'from must be a valid YYYY-MM-DD date or ISO-8601 datetime'
        });
      }
    }

    if (data.to !== undefined) {
      toDate = parseBangkokDateBound(data.to, 'to');
      if (!toDate) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['to'],
          message: 'to must be a valid YYYY-MM-DD date or ISO-8601 datetime'
        });
      }
    }

    if (fromDate && toDate && fromDate.getTime() > toDate.getTime()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['from'],
        message: 'from must be before or equal to to'
      });
    }
  })
  .transform((data) => ({
    q: data.q,
    category: data.category,
    fromDate: data.from ? parseBangkokDateBound(data.from, 'from') ?? undefined : undefined,
    toDate: data.to ? parseBangkokDateBound(data.to, 'to') ?? undefined : undefined
  }));

export type ListEventsQuery = z.infer<typeof listEventsQuerySchema>;
