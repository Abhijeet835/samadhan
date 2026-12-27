import { Router } from 'express';

import { healthCheck, requireReady } from './health.controller.js';

const router = Router();

router.get('/', healthCheck);
router.get('/ready', requireReady, healthCheck);

export default router;
