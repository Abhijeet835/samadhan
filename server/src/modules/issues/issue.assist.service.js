import { z } from 'zod';
import { assertNoContactInfo } from '../../utils/contactGuard.util.js';
import { requestStructuredText } from './structuredAi.service.js';
import { ISSUE_CATEGORIES, IMPORTANCE_LEVELS, hasDevanagari } from './issue.model.js';
import { getSetting } from '../wallet/wallet.service.js';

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

export function localSuggestion({ title, description }, allowed = ISSUE_CATEGORIES) {
  const text = (title + ' ' + description).trim();
  const category = categories.find(([key, re]) => allowed.includes(key) && re.test(text))?.[0];
  const line = description.split(/[.!?।\n]/).find(part => part.trim().length >= 5) || description;
  const words = line.trim().replace(/\s+/g, ' ');
  const suggested = words.length > 100 ? words.slice(0, 100).replace(/\s+\S*$/, '') : words;
  const importance = /city[- ]?wide|district|entire city|पूरे शहर|जिला/i.test(text) ? 'LARGE'
    : /several|multiple|ward|neighbou?rhood|कई|वार्ड|मोहल्ल/i.test(text) ? 'MEDIUM' : 'SMALL';
  return {
    title: title.length >= 5 ? title : suggested,
    description: description.trim().replace(/[ \t]+/g, ' '),
    category: category || (allowed.includes('OTHER') ? 'OTHER' : ''),
    importance, missing: Object.keys(details).filter(k => !details[k].test(description)), source: 'LOCAL',
  };
}

export async function suggestReport({ title = '', description, language }) {
  assertNoContactInfo({ title, description });
  const disabled = await getSetting('disabledIssueCategories');
  const allowed = ISSUE_CATEGORIES.filter(k => !disabled.includes(k));
  const fallback = localSuggestion({ title, description }, allowed);
  if (!allowed.length || /@|\b(?:house|flat|apt)\s*(?:no\.?\s*)?[#\d]|मकान\s*नं/i.test(title + ' ' + description)) return fallback;
  try {
    const input = { title, description };
    const output = await requestStructuredText({
      instruction: 'Help an Indian resident write a neutral civic report in ' + (language === 'hi' ? 'Hindi (Devanagari)' : 'English') +
        '. Summarise the observed problem in a short title. Rewrite the description clearly, preserving all facts, quantities and uncertainty. No names, allegations, invented dates or assumptions. Choose one category from ' +
        allowed.join(', ') + '. Scope is SMALL for one site, MEDIUM for a neighbourhood or LARGE for a whole city or wider. List only missing details: SINCE (duration), LANDMARK (public landmark), IMPACT (people affected).',
      input, schema: z.toJSONSchema(resultSchema, { target: 'draft-7', unrepresentable: 'any' }),
    });
    const suggestion = resultSchema.parse(output);
    assertNoContactInfo(suggestion);
    const text = suggestion.title + ' ' + suggestion.description;
    if (!allowed.includes(suggestion.category) || /@|[<>]|₹/.test(text) ||
        (language === 'hi' && !hasDevanagari(text))) return fallback;
    const quantities = new Set((title + ' ' + description).match(/\p{N}+/gu) ?? []);
    if (text.match(/\p{N}+/gu)?.some(n => !quantities.has(n))) return fallback;
    return { ...suggestion, missing: [...new Set(suggestion.missing)], source: 'GEMINI' };
  } catch {
    return fallback;
  }
}
