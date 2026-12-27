import { assertNoPrivateDetails } from '../../utils/privateDetails.js';
import { env } from '../../config/env.js';
import { getImportanceThresholds, getSetting } from '../wallet/wallet.service.js';
import { listIssues, listMyIssues } from '../issues/issue.service.js';
import { generalCategory, localSuggestion, suggestReport } from '../issues/issue.assist.service.js';
import { requestStructuredText } from '../issues/structuredAi.service.js';
import { searchHelpers, SERVICE_TERMS } from '../helpers/helper.service.js';
import { getAvailability, listMyBookings, listProviderBookings } from '../bookings/booking.service.js';
import { areaFilters, findPlace } from './assistant.model.js';
import { planSchema, responseSchema } from './assistant.schema.js';

const terms = new Map(Object.entries(SERVICE_TERMS).flatMap(([key, list]) =>
  list.split(' ').map(term => [term, key])));
const hasContact = text => {
  try { assertNoPrivateDetails(text); } catch { return true; }
  return /@|\b(?:password is|otp\b|api.?key|my address|my name is|house|flat|apt|room)\s*[:#=]?\s*\S+|hostel\s*(?:no\.?|number|#)?\s*\d+|पासवर्ड\s*[:=]|मेरा नाम|मकान\s*(?:नं|\d)|\p{N}{6,}/iu.test(text.replace(/835215/g, ''));
};

function interpret(text, context) {
  const words = text.toLowerCase().match(/[\p{L}\p{M}]+/gu) ?? [];
  const category = words.map(word => terms.get(word)).find(Boolean);
  const civic = localSuggestion({ title: '', description: text }).category;
  const issueCategory = civic === 'OTHER' ? undefined : civic;
  const general = generalCategory(text);
  const rules = [
    ['ESCALATION', /escalat|raise (?:it|this|my complaint) further|आगे (?:कैसे |बढ़ा|भेज)|समीक्षा अनुरोध/i],
    ['EXPLORE', /(?:find|show|search|list|browse|latest).*(?:reports?|issues?|complaints?)|शिकायतें दिखा/i],
    ...(category && !/report|complain|शिकायत/i.test(text) ? [['SERVICES', /(?:book|find|need|looking for|चाहिए|खोज)/i]] : []),
    ...(general ? [['GENERAL', /./]] : []),
    ['CANCEL', /cancel|reschedule|रद्द|कैंसिल/i],
    ['MY_BOOKINGS', /my (?:bookings?|visits?|requests?|jobs?)|track.*book|booking status|मेरी बुकिंग|मेरे काम|meri booking/i],
    ['MY_REPORTS', /my (?:reports?|issues?|complaints?)|मेरी शिकायत|मेरी रिपोर्ट|track.*(?:report|issue)/i],
    ['PROVIDER', /(?:become|register|apply|join|sign up).*provider|offer (?:a |my )?service|list my|provider (?:application|dashboard)|प्रदाता बन|सेवा (?:देन|पंजी)|काम देना|provider banna/i],
    ['ACCOUNT', /password|log ?in|sign ?in|sign ?up|register|email verif|खाता|लॉग ?इन|पासवर्ड/i],
    ['PRIVACY', /privacy|private|address visible|phone number|निजी|गोपनीयता/i],
    ['OUTREACH', /social media|automati[co]|department|outreach|telegram|tweet|facebook|authority|सोशल मीडिया|विभाग/i],
    ['SUPPORT', /support|target|threshold|votes?|समर्थन|लक्ष्य|वोट/i],
    ['FEES', /free|fees?|commission|wallet|payment|pay |मुफ्त|शुल्क|भुगतान|पैसे|फीस/i],
    ['EXPLORE', /(?:find|show|open|existing|nearby|search|list|near me|around|browse|any|latest).*(?:reports?|issues?|complaints?|potholes?)|(?:reports?|issues?) (?:in|near|at)|समस्याएँ|शिकायतें|रिपोर्ट (?:देख|ढूँढ)/i],
    ['REPORT', /report|complain|pothole|street ?light|drain|garbage|sewer|waterlog|power cut|रिपोर्ट|शिकायत|गड्ढ|कचरा|नाली|सड़क|shikayat/i],
    ['BOOKING_HELP', /how (?:do|can|to).*book|after booking|बुकिंग कैसे|कैसे बुक/i],
    ['CAMPUS', /estate office|campus (?:office|contact|direction|bus)|how to reach|परिसर तक|संपदा कार्यालय/i],
    ['SERVICES', /book|provider|service|repair|ride|सेवा|बुक|मरम्मत|मिस्त्री|ऑटो|chahiye/i],
  ];
  let topic = rules.find(([, pattern]) => pattern.test(text))?.[0];
  if (!topic && context.topic === 'GENERAL' && text.length >= 20) topic = 'GENERAL';
  if (category && !topic) topic = 'SERVICES';
  if (!topic && issueCategory && !category) topic = 'REPORT';
  const followUp = Boolean(context.topic && (category || findPlace(text) || /and |what about|instead|that|वहाँ|और |उसी|वहां/i.test(text)));
  if (!topic && followUp) topic = context.topic;
  return { topic: topic || (findPlace(text) ? 'SERVICES' : 'HELP'), category, issueCategory, followUp };
}

const instruction = [
  'Classify a Samadhan question in English, Hindi or Hinglish. Use previous filters only for follow-ups.',
  'SERVICES looks for real providers. CAMPUS is only for official BIT Mesra campus offices and directions. For a plumber, cab or other provider at BIT Mesra use SERVICES.',
  'BOOKING_HELP explains the booking process. MY_BOOKINGS and MY_REPORTS request the signed-in member’s own activity.',
  'PROVIDER covers listing a service. REPORT prepares a new civic problem. EXPLORE searches published reports.',
  'GENERAL is a complaint about a college, scholarship, service delay, policy or organisation without a location. ESCALATION explains requesting review.',
  'SUPPORT explains voting. OUTREACH covers government escalation, social posts or moderation. FEES covers payments.',
  'CANCEL covers changes or cancellations. ACCOUNT covers sign-in. PRIVACY covers personal information.',
  'Select HELP for unsupported tasks. Set category or issueCategory to NONE when unclear. A bus is not a taxi.',
  'Use secondary only when the question explicitly asks for a second topic. Do not invent a service.',
].join(' ');

async function plan(question, context) {
  try {
    const result = await requestStructuredText({
      instruction, chat: true, input: { question, previous: context }, schema: responseSchema, outputTokens: 1200,
    });
    const parsed = planSchema.safeParse(result);
    if (parsed.success) return parsed.data;
  } catch { /* The directory, account and civic tools work without a model. */ }
  return null;
}

async function directory(reply, viewer) {
  const { area, category } = reply.context;
  if (!area) return { ...reply, kind: 'ASK_AREA' };
  const filters = { ...areaFilters(area), ...(category && { category }) };
  const { items, pagination } = await searchHelpers({ ...filters, limit: 3 }, viewer);
  const providers = await Promise.all(items.map(async helper => {
    const card = {
      id: String(helper._id), name: helper.displayName, amountPaise: helper.basePricePaise,
      city: helper.serviceLocation.city, category: category || helper.categories[0],
    };
    if (viewer) {
      // A suggested time is never a reservation. Creation rechecks the slot.
      try {
        const day = await getAvailability({ helperId: helper._id }, viewer.userId);
        const next = day.slots.find(slot => slot.available);
        if (next) card.slot = { day: day.scheduledDate, label: next.label };
      } catch { /* No time recommendation for a stale listing or its owner. */ }
    }
    return card;
  }));
  return { ...reply, kind: providers.length ? 'MATCHES' : 'NO_MATCHES', filters, total: pagination.total, providers };
}

async function activity(reply, viewer) {
  if (!viewer) return { ...reply, kind: 'SIGN_IN' };
  const reports = reply.context.topic === 'MY_REPORTS';
  const provider = !reports && viewer.role === 'PROVIDER';
  const read = reports ? listMyIssues : provider ? listProviderBookings : listMyBookings;
  const data = await read(viewer.userId, { limit: 3 });
  const items = (data.issues || data.items).map(entry => ({
    status: entry.status, category: entry.category,
    ...(reports ? { title: entry.title } : { day: entry.scheduledDate }),
  }));
  return { ...reply, provider, total: data.pagination.total, items };
}

export async function answer({ message, language, context = {}, useAI = false }, viewer) {
  const localReply = { source: 'LOCAL', context: { topic: 'HELP' } };
  if (hasContact(message)) return { ...localReply, kind: 'PRIVATE' };
  const area = findPlace(message);
  const local = interpret(message, context);
  const canDraft = message.length >= 20 && !/^(?:how|where|can i|what|कैसे|क्या)\s|[?？]$/i.test(message);
  const drafting = ['REPORT', 'GENERAL'].includes(local.topic) && canDraft;
  const personal = ['MY_BOOKINGS', 'MY_REPORTS', 'ACCOUNT', 'PRIVACY'].includes(local.topic);
  // Do not send activity, results, stored drafts or credentials to the model.
  // Detailed reports use one drafting call instead of a second routing call.
  const ai = useAI && !drafting && !personal ? await plan(message, context) : null;
  // An explicit service request must query the directory even if the model
  // interprets a campus name as a request for official campus information.
  const direct = (local.category && local.topic === 'SERVICES') || ['ESCALATION', 'GENERAL'].includes(local.topic);
  let topic = direct || !ai || ai.topic === 'HELP' ? local.topic : ai.topic;
  if (topic === 'CAMPUS' && (area || context.area) !== 'BIT Mesra') topic = 'HELP';
  const follow = ai?.followUp || local.followUp;
  const previous = follow && context.topic === topic ? context : {};
  const next = { topic };
  if (['SERVICES', 'EXPLORE', 'CAMPUS'].includes(topic)) {
    const sharedArea = follow && ['SERVICES', 'CAMPUS', 'EXPLORE'].includes(context.topic) && context.area;
    next.area = area || sharedArea || undefined;
  }
  if (topic === 'SERVICES') next.category = local.category || (ai && ai.category !== 'NONE' && ai.category) || previous.category;
  if (topic === 'EXPLORE') next.issueCategory = local.issueCategory || (ai && ai.issueCategory !== 'NONE' && ai.issueCategory) || previous.issueCategory;
  const reply = { source: ai ? 'GEMINI' : 'LOCAL', kind: topic, context: next };
  if (ai && ai.secondary !== 'NONE' && ai.secondary !== topic) reply.related = ai.secondary;
  if (topic === 'SERVICES') return directory(reply, viewer);
  if (topic === 'MY_BOOKINGS' || topic === 'MY_REPORTS') return activity(reply, viewer);
  if (['REPORT', 'GENERAL'].includes(topic) && canDraft) {
    const scope = topic === 'GENERAL' ? 'GENERAL' : 'LOCAL';
    const draft = await suggestReport({ scope, description: message, language, useAI: useAI && !ai, chat: true });
    return { ...reply, kind: 'DRAFT', draft: { ...draft, scope }, source: draft.source };
  }
  if (topic === 'EXPLORE') {
    const filters = { ...areaFilters(next.area), ...(next.issueCategory && { category: next.issueCategory }) };
    const { issues, pagination } = await listIssues({ ...filters, limit: 3, resolvedOnly: 'false' });
    return { ...reply, filters, total: pagination.total, issues: issues.map(issue => ({
      id: String(issue._id), title: language === 'hi' && issue.titleHi || issue.title, status: issue.status,
    })) };
  }
  if (topic === 'ESCALATION') return { ...reply, preview: Boolean(await getSetting('demoMode') || !env.enableLiveOutreach) };
  if (topic === 'SUPPORT' || topic === 'OUTREACH') {
    const demo = await getSetting('demoMode');
    return { ...reply, targets: await getImportanceThresholds(demo), preview: Boolean(demo || !env.enableLiveOutreach) };
  }
  return reply;
}
