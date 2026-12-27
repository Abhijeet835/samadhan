import { z } from 'zod';

import { ALL_ACCEPTED_ISSUE_CATEGORIES, normalizeIssueCategory } from '../issues/issue.model.js';

const categoryEnum = z
  .enum([...ALL_ACCEPTED_ISSUE_CATEGORIES, '*'])
  .transform((v) => (v === '*' ? '*' : normalizeIssueCategory(v)));

const handlesSchema = z.object({
  x: z.string().max(100).optional().default(''),
  facebook: z.string().max(200).optional().default(''),
  instagram: z.string().max(100).optional().default(''),
});

export const createAuthoritySchema = z.object({
  scope: z.enum(['LOCAL', 'GENERAL']).default('LOCAL'),
  nameEn: z.string().min(2).max(200).trim(),
  nameHi: z.string().min(2).max(200).trim(),
  department: z.string().min(2).max(200).trim(),
  categories: z.array(categoryEnum).min(1),
  cityKeys: z.array(z.string().trim().min(1).max(100)).default([]),
  email: z.string().email('Invalid authority email').max(200),
  handles: handlesSchema.optional().default({}),
  website: z.string().max(300).optional().default(''),
  isActive: z.boolean().optional().default(true),
  isFallback: z.boolean().optional().default(false),
});

// Omit create defaults on partial updates. A name edit must never reactivate a disabled inbox.
export const updateAuthoritySchema = z.object(Object.fromEntries(
  Object.entries(createAuthoritySchema.shape).map(([key, field]) =>
    [key, (field instanceof z.ZodDefault ? field.removeDefault() : field).optional()]),
));

export const authorityIdParamSchema = z.object({
  id: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid authority id'),
});
