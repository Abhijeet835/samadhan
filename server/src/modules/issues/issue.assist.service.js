import { z } from 'zod';
import { requestStructuredText } from './structuredAi.service.js';
import { assertNoPrivateDetails } from '../../utils/privateDetails.js';
import { GENERAL_CATEGORIES, ISSUE_CATEGORIES, IMPORTANCE_LEVELS, hasDevanagari } from './issue.model.js';
import { getSetting } from '../wallet/wallet.service.js';

export function generalCategory(text) {
  if (/scholarship|stipend|bursary|pension|subsidy|financial aid|benefit payment|छात्रवृत्ति|स्कॉलरशिप|पेंशन|वजीफा|सब्सिडी/i.test(text)) return 'SCHOLARSHIPS_BENEFITS';
  if (/\b(?:policy|policies|legislation|regulation|dissent|ordinance|government decision)\b|नीति|कानून|असहमति|सरकारी फैसले/i.test(text)) return 'PUBLIC_POLICY';
  if (/pothole|sewage|drain|broken road|waterlog|garbage|street ?light|water supply|power cut|सड़क|नाली|बिजली|कचरा/i.test(text)) return null;
  if (/college|university|hostel|school fees|\bexam(?:s|ination|inations)?\b|marksheet|transcript|tuition|admission|semester|degree certificate|कॉलेज|छात्रावास|महाविद्यालय|विश्वविद्यालय|परीक्षा|प्रवेश|अंकपत्र/i.test(text)) return 'EDUCATION_ADMIN';
  if (/government service|public service|government portal|government department|certificate|ration card|licen[cs]e renewal|सरकारी सेवा|प्रमाण ?पत्र|राशन कार्ड/i.test(text)) return 'GOVERNMENT_SERVICES';
  if (/general (?:issue|report|complaint|grievance)|without (?:a )?(?:location|pin|map)|सामान्य शिकायत|बिना स्थान/i.test(text)) return 'OTHER';
  return null;
}

const categories = [
  ['SEWAGE_DRAINAGE', /drain|sewer|sewage|waterlog|नाल[ीेा]|सीवर|जलभराव/i],
  ['GARBAGE_MANAGEMENT', /garbage|waste|trash|litter|rubbish|कूड़|कचर|सफाई/i],
  ['STRAY_ANIMALS', /stray|dogs?|cattle|पशु|कुत्त|आवारा/i],
  ['BROKEN_ROADS', /pothole|road|footpath|pavement|bridge|सड़क|गड्ढ|फुटपाथ|पुल/i],
  ['EDUCATION_INFRA', /school|college|classroom|library|विद्यालय|स्कूल|शिक्षा/i],
  ['PUBLIC_FACILITIES', /park|bus stop|toilet|street ?light|stoplight|पार्क|शौचालय|स्ट्रीट लाइट/i],
  ['WATER_ELECTRICITY', /water|electric|power|voltage|pipe|पानी|बिजली|पाइप/i],
];
const details = {
  SINCE: /since|today|yesterday|hours?|days?|weeks?|months?|दिन|सप्ताह|महीन|आज|कल|घंट/i,
  LANDMARK: /near|beside|opposite|behind|next to|outside|across|पास|सामने|बगल|पीछे|बाहर/i,
  IMPACT: /residents?|children|people|commuters?|pedestrians?|traffic|students?|बच्च|लोग|निवासी|वाहन|पैदल|छात्र/i,
};
const resultSchema = z.strictObject({
  title: z.string().trim().min(5).max(150),
  description: z.string().trim().min(20).max(2000),
  category: z.enum(ISSUE_CATEGORIES),
  importance: z.enum(IMPORTANCE_LEVELS),
  missing: z.array(z.enum(Object.keys(details))).max(3),
});

export function localSuggestion({ title = '', description, scope }, allowed = ISSUE_CATEGORIES) {
  const text = (title + ' ' + description).trim();
  const inferred = generalCategory(text);
  const general = scope ? scope === 'GENERAL' : Boolean(inferred);
  const category = general ? (allowed.includes(inferred) ? inferred : '') : categories.find(([key, re]) => allowed.includes(key) && re.test(text))?.[0];
  const line = description.split(/[.!?।\n]/).find(part => part.trim().length >= 5) || description;
  const words = line.trim().replace(/\s+/g, ' ');
  const suggested = words.length > 100 ? words.slice(0, 100).replace(/\s+\S*$/, '') : words;
  const importance = general ? (/nationwide|across india|all universities|statewide|देशभर|राज्यभर/i.test(text) ? 'LARGE'
    : /students|multiple|several|batch|community|छात्रों|सभी|कई/i.test(text) ? 'MEDIUM' : 'SMALL') : /city[- ]?wide|district|entire city|पूरे शहर|जिला/i.test(text) ? 'LARGE'
    : /several|multiple|ward|neighbou?rhood|कई|वार्ड|मोहल्ल/i.test(text) ? 'MEDIUM' : 'SMALL';
  return {
    title: title.length >= 5 ? title : suggested,
    description: description.trim().replace(/[ \t]+/g, ' '),
    category: category || (allowed.includes('OTHER') ? 'OTHER' : ''),
    importance, missing: Object.keys(details).filter(k => (!general || k !== 'LANDMARK') && !details[k].test(description)), source: 'LOCAL',
  };
}

export async function suggestReport({ title = '', description, language, scope = 'LOCAL', chat = false, useAI = true }) {
  assertNoPrivateDetails(title, description);
  const general = scope === 'GENERAL';
  const disabled = await getSetting('disabledIssueCategories');
  const allowed = ISSUE_CATEGORIES.filter(k => !disabled.includes(k) && (k === 'OTHER' || GENERAL_CATEGORIES.includes(k) === general));
  const fallback = localSuggestion({ title, description, scope }, allowed);
  if (!useAI || !allowed.length || /@|\b(?:house|flat|apt)\s*(?:no\.?\s*)?[#\d]|मकान\s*नं/i.test(title + ' ' + description)) return fallback;
  try {
    const input = { title, description };
    const schema = resultSchema.extend({
      category: z.enum(allowed),
      ...(general && { missing: z.array(z.enum(['SINCE', 'IMPACT'])).max(2) }),
    });
    const output = await requestStructuredText({
      instruction: 'Help an Indian resident write a neutral civic report in ' + (language === 'hi' ? 'Hindi (Devanagari)' : 'English') +
        '. Summarise the observed problem in a short title. Rewrite the description clearly, preserving all facts, quantities and uncertainty. Keep numbers in the exact form provided, including numbers written in words. No names, allegations, invented dates or assumptions. Choose one category from ' +
        allowed.join(', ') + (general ? '. This is a general complaint. Preserve the viewpoint without endorsing it. No locations or personal identifiers. SMALL means one person, MEDIUM a group or institution, LARGE a wider policy or system. Only list missing SINCE (duration) or IMPACT (people affected).' : '. Scope is SMALL for one site, MEDIUM for a neighbourhood or LARGE for a whole city or wider. List only missing details: SINCE (duration), LANDMARK (public landmark), IMPACT (people affected).'),
      input, chat, schema: z.toJSONSchema(schema, { target: 'draft-7', unrepresentable: 'any' }),
    });
    const suggestion = schema.parse(output);
    assertNoPrivateDetails(suggestion.title, suggestion.description);
    const text = suggestion.title + ' ' + suggestion.description;
    if (!allowed.includes(suggestion.category) || /@|[<>]|₹/.test(text) ||
        (language === 'hi' && !hasDevanagari(text))) return fallback;
    const quantities = new Set((title + ' ' + description).match(/\p{N}+/gu) ?? []);
    if (text.match(/\p{N}+/gu)?.some(n => !quantities.has(n))) return fallback;
    return { ...suggestion, missing: [...new Set(suggestion.missing)].filter(key => fallback.missing.includes(key)), source: 'GEMINI' };
  } catch {
    return fallback;
  }
}
