import { z } from 'zod';
import {
  ALL_ACCEPTED_ISSUE_CATEGORIES,
  GENERAL_CATEGORIES,
  IMPORTANCE_LEVELS,
  ISSUE_STATUSES,
  ISSUE_TYPES,
  SOLVER_TYPES,
  normalizeIssueCategory,
} from './issue.model.js';
import { normalizeIndianState } from '../../constants/indiaLocations.js';

const categoryField = z
  .enum(ALL_ACCEPTED_ISSUE_CATEGORIES)
  .transform(normalizeIssueCategory);

export const reportScope = z.enum(['LOCAL', 'GENERAL']);
export const escalationSchema = z.strictObject({ confirm: z.literal(true) });

export const assistSchema = z.object({
  scope: reportScope.optional(),
  title: z.string().trim().max(150).default(''),
  description: z.string().trim().min(20).max(2000),
  language: z.enum(['en', 'hi']).default('en'),
});

export const createIssueSchema = z.object({
  scope: reportScope.optional(),
  topic: z.string().trim().min(2).max(120).regex(/[\p{L}\p{N}]/u).optional(),
  desiredOutcome: z.string().trim().min(5).max(400).optional(),
  allowSocial: z.boolean().optional(),
  title: z.string().trim().min(5, 'Title must be at least 5 characters').max(150),
  description: z.string().trim().min(20, 'Description must be at least 20 characters').max(2000),
  language: z.enum(['en', 'hi']).optional(),
  issueLang: z.enum(['en', 'hi']).optional(),
  titleHi: z.string().trim().min(5).max(150).optional(),
  descriptionHi: z.string().trim().min(20).max(2000).optional(),
  category: categoryField,
  issueType: z.literal('SOCIAL_EXPLOSION').default('SOCIAL_EXPLOSION'),
  importance: z.enum(IMPORTANCE_LEVELS).optional().default('MEDIUM'),
  fundingGoalPaise: z.literal(0).optional(),
  photos: z.array(z.url({ protocol: /^https$/ }).max(1200)).max(3).optional().default([]),
  location: z.object({
    coordinates: z
      .tuple([
        z.number().min(68).max(98),
        z.number().min(6).max(38),
      ])
      .describe('[longitude, latitude]'),
    country: z.literal('India').default('India'),
    address: z.string().max(300).optional().default(''),
    addressHi: z.string().max(300).optional(),
    city: z.string().max(100).optional().default(''),
    cityHi: z.string().max(100).optional(),
    state: z.string().max(100).optional().default('').transform(normalizeIndianState),
    pincode: z.string().regex(/^\d{6}$/, 'Pincode must be 6 digits').optional().or(z.literal('')).default(''),
  }).optional(),
  idempotencyKey: z.string().trim().min(8).max(100),
  force: z.boolean().optional().default(false),
}).superRefine((data, ctx) => {
  const fail = key => ctx.addIssue({ code: 'custom', path: [key], message: 'Invalid field for this report type.' });
  if (data.scope === 'GENERAL') {
    if (data.location !== undefined) fail('location');
    if (data.photos.length) fail('photos');
    if (!data.topic) fail('topic');
    if (!data.desiredOutcome) fail('desiredOutcome');
    if (![...GENERAL_CATEGORIES, 'OTHER'].includes(data.category)) fail('category');
  } else {
    if (!data.location) fail('location');
    if (data.topic || data.desiredOutcome || data.allowSocial !== undefined) fail('scope');
    if (GENERAL_CATEGORIES.includes(data.category)) fail('category');
  }
});

export const listIssuesQuerySchema = z.object({
  includeExamples: z.enum(['true', 'false']).optional(),
  scope: reportScope.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12),
  category: categoryField.optional(),
  status: z.enum(ISSUE_STATUSES).optional(),
  issueType: z.enum(ISSUE_TYPES).optional(),
  importance: z.enum(IMPORTANCE_LEVELS).optional(),
  state: z.string().max(100).optional(),
  city: z.string().max(100).optional(),
  resolvedOnly: z.enum(['true', 'false']).optional(),
  thresholdReached: z.enum(['true', 'false']).optional(),
  lang: z.enum(['en', 'hi']).optional(),
  q: z.string().max(100).optional(),
  sort: z.enum(['latest', 'fund', 'supporters']).default('latest'),
});

export const transitionIssueSchema = z.object({
  status: z.enum(ISSUE_STATUSES),
  note: z.string().max(500).optional().default(''),
});

export const resolveIssueSchema = z.object({
  solverType: z.enum(SOLVER_TYPES),
  organizationName: z.string().trim().min(2).max(160),
  departmentOrLead: z.string().max(140).trim().optional().default(''),
  resolutionDetails: z.string().trim().min(10).max(1000),
  impactSummary: z.string().max(500).trim().optional().default(''),
  promotion: z
    .object({
      enabled: z.boolean().optional().default(false),
      tagline: z.string().max(200).trim().optional().default(''),
      badgeText: z.string().max(80).trim().optional().default(''),
      websiteUrl: z.union([z.literal(''), z.url({ protocol: /^https$/ }).max(300)]).default(''),
    })
    .optional(),
});

export const issueIdParamSchema = z.object({
  issueId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid issue id'),
});

export const mapQuerySchema = z.object({
  west: z.coerce.number().optional(),
  south: z.coerce.number().optional(),
  east: z.coerce.number().optional(),
  north: z.coerce.number().optional(),
  category: categoryField.optional(),
  status: z.string().max(120).optional(),
  minTier: z.coerce.number().int().min(0).max(2).optional().default(0),
  limit: z.coerce.number().int().min(1).max(300).optional().default(200),
  lang: z.enum(['en', 'hi']).optional(),
});

export const supportIssueSchema = z.object({
  idempotencyKey: z.string().trim().min(8).max(100),
  amountPaise: z.never().optional(),
});

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
