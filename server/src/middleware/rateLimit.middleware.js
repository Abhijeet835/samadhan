import { createHmac } from 'node:crypto';
import { env } from '../config/env.js';
import { apiError } from '../utils/apiResponse.js';
import RequestBucket from './rateLimit.model.js';

// One atomic counter per route group and account or IP across all workers.
// The database clock starts the next window even if TTL cleanup runs late.
export function rateLimit({ windowMs = 60_000, max = 60, perUser = false, scope } = {}) {
  return async (req, res, next) => {
    const subject = perUser && req.user?.userId ? 'user:' + req.user.userId : 'ip:' + (req.ip || 'unknown');
    const group = scope || [req.method, req.baseUrl, req.route.path].join(':');
    const _id = createHmac('sha256', env.jwtSecret)
      .update(JSON.stringify(['samadhan-rate-limit', group, subject])).digest('hex');
    const active = { $gt: ['$expiresAt', '$$NOW'] };
    const update = [{ $set: {
      count: { $cond: [active, { $add: ['$count', 1] }, 1] },
      expiresAt: { $cond: [active, '$expiresAt', { $add: ['$$NOW', windowMs] }] },
    } }];
    const increment = upsert => RequestBucket.findOneAndUpdate({ _id }, update, {
      upsert, returnDocument: 'after', updatePipeline: true,
    }).lean();
    let bucket;
    try {
      bucket = await increment(true);
    } catch (error) {
      if (error.code !== 11000) throw error;
      bucket = await increment(false);
    }
    if (!bucket || bucket.count > max) {
      const wait = bucket ? bucket.expiresAt.getTime() - Date.now() : windowMs;
      res.set('Retry-After', String(Math.max(1, Math.ceil(wait / 1000))));
      return res.status(429).json(apiError('RATE_LIMITED', 'Too many requests. Please slow down.'));
    }
    return next();
  };
}
