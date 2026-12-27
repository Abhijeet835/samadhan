import { z } from 'zod';

export const MAX_BYTES = 5 * 1024 * 1024;
export const imageSchema = z.object({
  mimetype: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  buffer: z.instanceof(Buffer).refine(b => b.length > 0 && b.length <= MAX_BYTES),
}).refine(({ mimetype, buffer }) => {
  if (mimetype === 'image/png') return buffer.subarray(0, 8).toString('hex') === '89504e470d0a1a0a';
  if (mimetype === 'image/jpeg') return buffer.subarray(0, 3).toString('hex') === 'ffd8ff';
  return buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP';
});
