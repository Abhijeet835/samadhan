import { Router } from 'express';

import { authenticate } from '../../middleware/auth.middleware.js';
import { rateLimit } from '../../middleware/rateLimit.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { chat } from './assistant.controller.js';
import { chatSchema } from './assistant.schema.js';

const router = Router();

// An expired session must refresh or sign out before account-specific replies.
router.post('/chat',
  rateLimit({ scope: 'assistant-ip', max: 40 }),
  (req, res, next) => req.get('Authorization') ? authenticate(req, res, next) : next(),
  rateLimit({ max: 12, perUser: true }), validate(chatSchema), chat,
);

export default router;
