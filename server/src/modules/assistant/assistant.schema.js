import { z } from 'zod';
import { LOCAL_CATEGORIES } from '../helpers/helper.constants.js';
import { ISSUE_CATEGORIES } from '../issues/issue.model.js';
import { topics, placeNames } from './assistant.model.js';

export const chatSchema = z.strictObject({
  message: z.string().trim().min(1).max(600),
  language: z.enum(['en', 'hi']).default('en'),
  useAI: z.boolean().default(false),
  context: z.strictObject({
    topic: z.enum(topics).optional(),
    area: z.enum(placeNames).optional(),
    category: z.enum(LOCAL_CATEGORIES).optional(),
    issueCategory: z.enum(ISSUE_CATEGORIES).optional(),
  }).default({}),
});

// The model selects read-only operations. It cannot write copy about real
// providers, supply a URL, set a price or decide which records a user can see.
export const planSchema = z.strictObject({
  topic: z.enum(topics),
  category: z.enum([...LOCAL_CATEGORIES, 'NONE']),
  issueCategory: z.enum([...ISSUE_CATEGORIES, 'NONE']),
  followUp: z.boolean(),
  secondary: z.enum(['NONE', 'BOOKING_HELP', 'CANCEL', 'FEES', 'SUPPORT', 'OUTREACH', 'PRIVACY']),
});
export const responseSchema = z.toJSONSchema(planSchema, { target: 'draft-7' });
