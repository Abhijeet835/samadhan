import express from 'express';
import * as userController from './user.controller.js';
import { authenticate } from '../../middleware/auth.middleware.js';
import { rateLimit } from '../../middleware/rateLimit.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import {
  verifyEmailSchema, requestRecoverySchema, resetPasswordSchema,
  registerSchema,
  loginSchema,
  updateProfileSchema,
  changePasswordSchema,
  switchModeSchema,
} from './user.schema.js';

const router = express.Router();

const accounts = rateLimit({ scope: 'account-access', windowMs: 10 * 60_000, max: 30 });
const codes = rateLimit({ scope: 'account-recovery', windowMs: 15 * 60_000, max: 8 });
router.get('/email/options', userController.emailOptions);
router.post('/email/request', authenticate, rateLimit({ windowMs: 3600_000, max: 6, perUser: true }), userController.requestEmailCode);
router.post('/email/verify', authenticate, rateLimit({ max: 6, perUser: true }), validate(verifyEmailSchema), userController.verifyEmail);
router.post('/password/request', codes, validate(requestRecoverySchema), userController.requestRecovery);
router.post('/password/reset', codes, validate(resetPasswordSchema), userController.resetPassword);

// Public routes
router.post('/register', accounts, validate(registerSchema), userController.register);
router.post('/login', accounts, validate(loginSchema), userController.login);
router.post('/refresh', rateLimit({ max: 40 }), userController.refresh);

// Protected routes
router.get('/me', authenticate, userController.getMe);
router.patch(
  '/profile',
  authenticate,
  validate(updateProfileSchema),
  userController.updateProfile,
);
router.post(
  '/change-password',
  authenticate,
  rateLimit({ max: 5, perUser: true }),
  validate(changePasswordSchema),
  userController.changePassword,
);
router.post(
  '/switch-mode',
  authenticate,
  validate(switchModeSchema),
  userController.switchMode,
);

export default router;
