import { sendError, sendSuccess } from '../../utils/apiResponse.js';
import { getHealthStatus } from './health.service.js';

export function healthCheck(_req, res) {
  return sendSuccess(res, getHealthStatus());
}

export function requireReady(_req, res, next) {
  if (getHealthStatus().ready) return next();
  return sendError(res, { statusCode: 503, code: 'DATABASE_UNAVAILABLE', message: 'Service temporarily unavailable.' });
}
