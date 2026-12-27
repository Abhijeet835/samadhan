import { z } from 'zod';
import { assertNoContactInfo } from '../../utils/contactGuard.util.js';
import { requestStructuredText } from '../issues/structuredAi.service.js';
import { sanitizeIssueForContent } from './sanitize.js';

const captions = z.strictObject({ captionEn: z.string().min(4), captionHi: z.string().min(4) });
const output = z.strictObject({
  X: captions, FACEBOOK: captions, INSTAGRAM: captions, TELEGRAM: captions, WHATSAPP: captions,
  REDDIT: captions.extend({ titleEn: z.string().min(5).max(200), titleHi: z.string().min(5).max(200) }),
});

// The model may draft wording, never a destination, identity or link.
// Append canonical links in code. Any invalid field falls back to templates.
export async function generateWithGemini({ issue, shareUrl }) {
  try {
    const input = sanitizeIssueForContent(issue);
    const posts = output.parse(await requestStructuredText({
      input,
      instruction: 'Write a short factual English and Hindi social caption for each listed network for Samadhan, an independent community platform. Use Hindi script for Hindi fields. Describe a reported civic issue neutrally. No names, blame, claims about officials, links, mentions, payment or fundraising. Ask for review. Keep X within 150 characters and other captions within 500. Supply short Reddit titles.',
      schema: z.toJSONSchema(output, { target: 'draft-7' }), outputTokens: 4800,
    }));
    const knownNumbers = new Set(JSON.stringify(input).match(/\p{N}+/gu) ?? []);
    for (const [platform, post] of Object.entries(posts)) {
      for (const [key, value] of Object.entries(post)) {
        const text = value.replaceAll(shareUrl, '').trim();
        assertNoContactInfo({ text });
        if (text.length < 4 || /₹|rupees?|paise|रुपये|\bRs\.?\s*\d|[@<>]|www\.|:\/\//i.test(text)
            || text.match(/\p{N}+/gu)?.some(n => !knownNumbers.has(n))
            || (key.endsWith('Hi') && !/[\u0900-\u097f]/.test(text))) {
          throw new Error('Unsafe draft');
        }
        const caption = key.startsWith('caption') ? text + ' ' + shareUrl : text;
        if (caption.length > (platform === 'X' ? 280 : 1000)) throw new Error('Draft too long');
        post[key] = caption;
      }
    }
    return { success: true, posts };
  } catch {
    return { success: false, error: 'No validated bilingual draft available' };
  }
}
