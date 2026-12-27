import { sendSuccess } from '../../utils/apiResponse.js';
import { uploadImageFor } from './uploads.service.js';

export async function uploadImage(req, res, next) {
  try {
    return sendSuccess(res, await uploadImageFor(req.user.userId, req.file), 201);
  } catch (err) {
    return next(err);
  }
}
