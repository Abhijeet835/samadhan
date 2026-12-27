import express from 'express';
import * as socialController from './social.controller.js';
import { authenticate } from '../../middleware/auth.middleware.js';
import { requireAdmin } from '../../middleware/role.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import {
  issueIdParamSchema,
  listPostsQuerySchema,
  postIdParamSchema,
  settingsSchema,
  takedownSchema,
} from './social.schema.js';
import { rateLimit } from '../../middleware/rateLimit.middleware.js';

// Public routes
export const publicRouter = express.Router();

publicRouter.get(
  '/issues/:issueId/social',
  validate(issueIdParamSchema, 'params'),
  socialController.getIssuePosts,
);
publicRouter.post(
  '/:postId/click',
  rateLimit({ max: 60 }),
  validate(postIdParamSchema, 'params'),
  socialController.clickPost,
);

// Admin routes
export const adminRouter = express.Router();

adminRouter.use(authenticate, requireAdmin);

adminRouter.param('postId', (req, _res, next, value) => {
  try {
    postIdParamSchema.parse({ postId: value });
    next();
  } catch (error) {
    next(error);
  }
});

adminRouter.get('/', validate(listPostsQuerySchema, 'query'), socialController.listPosts);
adminRouter.post('/:postId/publish', socialController.publishPost);
adminRouter.post('/:postId/retry', socialController.retryPost);
adminRouter.post('/:postId/regenerate', socialController.regeneratePost);
adminRouter.post('/:postId/takedown', validate(takedownSchema), socialController.takedownPost);
adminRouter.patch('/settings', validate(settingsSchema), socialController.updateSettings);
