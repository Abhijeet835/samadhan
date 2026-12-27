import { sendSuccess } from '../../utils/apiResponse.js';
import { answer } from './assistant.service.js';

export async function chat(req, res, next) {
  res.set('Cache-Control', 'private, no-store');
  try {
    return sendSuccess(res, await answer(req.validated.body, req.user));
  } catch (error) {
    return next(error);
  }
}
