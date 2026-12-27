import { z } from 'zod';
import { SERVICE_SLOTS } from '../bookings/booking.slots.js';

import {
  ALL_ACCEPTED_LOCAL_CATEGORIES,
  SEARCH_RADII_KM,
  normalizeLocalCategory,
} from './helper.constants.js';
import { normalizeIndianState } from '../../constants/indiaLocations.js';

const phoneRegex = /^[6-9]\d{9}$/;

const categoryField = z
  .enum(ALL_ACCEPTED_LOCAL_CATEGORIES)
  .transform(normalizeLocalCategory);

const serviceLocationSchema = z.object({
  coordinates: z.tuple([z.number().min(68).max(98), z.number().min(6).max(38)]),
  address: z.string().max(300).optional().default(''),
  city: z.string().trim().min(1).max(100),
  state: z.string().max(100).optional().default('').transform(normalizeIndianState),
  pincode: z.string().regex(/^\d{6}$/).optional().or(z.literal('')).default(''),
});

export const registerHelperSchema = z.object({
  displayName: z.string().trim().min(2).max(80),
  phone: z.string().regex(phoneRegex, 'Valid 10-digit Indian mobile required'),
  categories: z.array(categoryField).min(1).max(4).transform((arr) => [...new Set(arr)]),
  experienceYears: z.coerce.number().int().min(0).max(60).optional().default(0),
  bio: z.string().trim().min(20).max(600),
  priceHint: z.string().max(80).trim().optional().default(''),
  basePricePaise: z.coerce.number().int().min(100).max(5000000),
  serviceLocation: serviceLocationSchema,
  radiusKm: z.coerce.number().int().min(1).max(25).optional().default(5),
  servesBitMesra: z.boolean().default(false),
  photoUrl: z.string().url().optional().or(z.literal('')).default(''),
});

// Zod applies defaults even through partial(). Strip registration defaults
// from PATCH so pausing a listing cannot reset its price, radius or photo.
export const updateHelperSchema = z.object({
  ...Object.fromEntries(Object.entries(registerHelperSchema.shape).map(([key, schema]) =>
    [key, (schema instanceof z.ZodDefault ? schema.removeDefault() : schema).optional()])),
  schedule: z.object({
    weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7).transform(arr => [...new Set(arr)]),
    hours: z.array(z.number().int().refine(hour => SERVICE_SLOTS.some(s => s.hour === hour)))
      .min(1).max(SERVICE_SLOTS.length).transform(arr => [...new Set(arr)]),
  }).optional(),
  isAvailable: z.boolean().optional(),
});

export const searchQuerySchema = z.object({
  category: categoryField.optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  state: z.string().max(100).optional(),
  city: z.string().max(100).optional(),
  q: z.string().max(100).optional(),
  radiusKm: z.coerce
    .number()
    .int()
    .refine((v) => SEARCH_RADII_KM.includes(v), 'radiusKm must be 2, 5, 10 or 25')
    .optional()
    .default(5),
  sort: z.enum(['nearest', 'rating', 'price_asc', 'price_desc', 'bookings']).optional(),
  page: z.coerce.number().int().min(1).max(10000).optional().default(1),
  limit: z.coerce.number().int().min(1).max(50).optional().default(12),
}).refine(({ lat, lng }) => (lat == null) === (lng == null), 'Supply both latitude and longitude.');

export const reviewSchema = z.object({
  rating: z.coerce.number().int().min(1).max(5),
  comment: z.string().max(500).trim().optional().default(''),
});

export const flagSchema = z.object({
  reason: z.string().min(5).max(300).trim(),
});

export const helperIdParamSchema = z.object({
  helperId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid helper id'),
});

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(50).optional().default(10),
});

export const adminHelperQuerySchema = paginationQuerySchema.extend({
  verificationStatus: z.enum(['PENDING', 'VERIFIED', 'REJECTED']).optional(),
  isHidden: z.enum(['true', 'false']).optional(),
  category: categoryField.optional(),
});

export const adminHelperPatchSchema = z.object({
  campusReviewedAt: z.iso.datetime().optional(),
  verificationStatus: z.enum(['VERIFIED', 'REJECTED']).optional(),
  rejectionReason: z.string().max(300).trim().optional(),
  isHidden: z.boolean().optional(),
});
