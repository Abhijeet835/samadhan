import express from 'express';
import multer from 'multer';
import { authenticate } from '../../middleware/auth.middleware.js';
import { rateLimit } from '../../middleware/rateLimit.middleware.js';
import { uploadImage } from './uploads.controller.js';
import { MAX_BYTES } from './uploads.schema.js';

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES, files: 1, fields: 0, parts: 2 },
});
router.post('/image', authenticate, rateLimit({ max: 12, perUser: true }), upload.single('image'), uploadImage);
export default router;
