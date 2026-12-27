import * as userService from './user.service.js';
import * as emailService from './user.email.service.js';
import { sendSuccess, ApiError } from '../../utils/apiResponse.js';
import { verifyToken } from '../../utils/jwt.util.js';

export async function register(req, res) {
  return sendSuccess(res, await userService.registerUser(req.body), 201);
}

export async function login(req, res) {
  return sendSuccess(res, await userService.loginUser(req.body.email, req.body.password));
}

export async function getMe(req, res) {
  return sendSuccess(res, { user: await userService.getUserProfile(req.user.userId) });
}

export async function updateProfile(req, res) {
  return sendSuccess(res, { user: await userService.updateUserProfile(req.user.userId, req.body) });
}

export async function changePassword(req, res) {
  const { currentPassword, newPassword } = req.body;
  return sendSuccess(res, await userService.changePassword(req.user.userId, currentPassword, newPassword));
}

export async function switchMode(req, res) {
  return sendSuccess(res, { user: await userService.switchMode(req.user.userId, req.body.mode) });
}

export async function refresh(req, res) {
  const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
  if (!token) throw new ApiError('Refresh token required', 401, 'UNAUTHORIZED');
  let payload;
  try {
    payload = verifyToken(token, 'refresh');
  } catch {
    throw new ApiError('Please sign in again', 401, 'INVALID_TOKEN');
  }
  return sendSuccess(res, await userService.refreshAccessToken(payload.userId, payload.version));
}

export async function emailOptions(_req, res) {
  return sendSuccess(res, { available: await emailService.memberEmailEnabled() });
}

export async function requestEmailCode(req, res) {
  await emailService.requestVerification(req.user.userId);
  return sendSuccess(res, { requested: true });
}

export async function verifyEmail(req, res) {
  await emailService.confirmVerification(req.user.userId, req.body.code);
  return sendSuccess(res, { user: await userService.getUserProfile(req.user.userId) });
}

export async function requestRecovery(req, res) {
  await emailService.requestRecovery(req.body.email);
  return sendSuccess(res, { requested: true });
}

export async function resetPassword(req, res) {
  await emailService.resetPassword(req.body);
  return sendSuccess(res, { reset: true });
}
