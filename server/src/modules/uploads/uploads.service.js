import { isCloudinaryConfigured, uploadImageBuffer } from '../../config/cloudinary.js';
import { ApiError } from '../../utils/apiResponse.js';
import ImageUpload from './uploads.model.js';
import { imageSchema } from './uploads.schema.js';

export async function uploadImageFor(owner, file) {
  if (!isCloudinaryConfigured) throw new ApiError('Photo uploads are unavailable.', 503, 'CLOUDINARY_NOT_CONFIGURED');
  if (!file) throw new ApiError('Select an image.', 400, 'IMAGE_REQUIRED');
  const parsed = imageSchema.safeParse(file);
  if (!parsed.success) throw new ApiError('Choose a JPEG, PNG or WebP image.', 400, 'INVALID_IMAGE_TYPE');
  let url;
  try {
    url = await uploadImageBuffer(parsed.data.buffer);
    if (new URL(url).protocol !== 'https:') throw new Error('Expected a secure URL.');
  } catch {
    throw new ApiError('Photo upload failed. Please try again.', 502, 'UPLOAD_FAILED');
  }
  await ImageUpload.create({ owner, url });
  return { url };
}

// Only URLs returned by our uploader for this account may enter public pages.
export async function requireOwnedImages(owner, urls) {
  if (!urls?.length) return;
  const unique = [...new Set(urls)];
  if (unique.length !== urls.length || await ImageUpload.countDocuments({ owner, url: { $in: unique } }) !== unique.length) {
    throw new ApiError('Select photos uploaded by this account.', 400, 'IMAGE_NOT_OWNED');
  }
}
