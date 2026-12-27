import { ApiError } from './apiResponse.js';
import { assertNoContactInfo } from './contactGuard.util.js';

// Broad public grievances and model inputs must not contain personal case data.
// Dates and school years are useful context, so allow normal four-digit years.
export function assertNoPrivateDetails(...values) {
  for (const value of values) {
    if (typeof value !== 'string') continue;
    const text = value.normalize('NFKC').replace(/[\u200b-\u200f\ufeff]/g, '');
    assertNoContactInfo({ text });
    const withoutSchoolYear = text
      .replace(/\b(?:(?:19|20)\d{2}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/](?:19|20)\d{2})\b/gu, 'date')
      .replace(/\b(?:19|20)\d{2}\s*[-–/]\s*(?:19|20)\d{2}\b/gu, 'year');
    if (/(?:aadhaar?|aadhar|आधार|खाता|account)\s*[:#-]?\s*\p{N}{4,}|\p{N}(?:[\s-]*\p{N}){7,}|\b[A-Z]{5}\d{4}[A-Z]\b|\b[A-Z]{4}0[A-Z0-9]{6}\b|(?:aadhaar?|aadhar|account|application|registration|roll|student|admission|enrol+ment|beneficiary|case|scholarship|reference)\s*(?:id|no\.?|number|#)\s*(?:is|[:=#-])?\s*[a-z0-9.\/-]*\d{3,}|(?:आधार|खाता|रोल|आवेदन|पंजीकरण|छात्रवृत्ति)\s*(?:संख्या|क्रमांक|आईडी|नंबर|नं\.?)\s*[:#-]?\s*\p{N}{3,}|\b(?:otp|password|pin code)\s*(?:[:=]|is\s+)\s*\S+|\S+@\S+/iu.test(withoutSchoolYear)) {
      throw new ApiError('Remove account and personal identifiers before continuing.', 400, 'PRIVATE_DETAILS');
    }
  }
}
