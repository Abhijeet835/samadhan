import { INDIA_STATES_AND_UTS } from '../../constants/indiaLocations.js';
import { mentionsMesra } from '../helpers/coverage.service.js';

// Read-only conversation model. A client can retain a topic and filters, never
// an account identifier or authority to carry out an action. No stored chats.
export const topics = [
  'SERVICES', 'CAMPUS', 'BOOKING_HELP', 'CANCEL', 'MY_BOOKINGS', 'PROVIDER', 'FEES',
  'GENERAL', 'ESCALATION', 'REPORT', 'EXPLORE', 'MY_REPORTS', 'SUPPORT', 'OUTREACH', 'ACCOUNT', 'PRIVACY', 'HELP',
];

const cities = INDIA_STATES_AND_UTS.flatMap(state => state.cities.map(city => ({
  name: city.nameEn, aliases: [city.nameEn.toLowerCase(), city.nameHi],
}))).sort((a, b) => b.name.length - a.name.length);

export const placeNames = ['BIT Mesra', ...new Set(cities.map(city => city.name))];
export function findPlace(message) {
  if (mentionsMesra(message)) return 'BIT Mesra';
  const words = ' ' + message.toLowerCase().replace(/[^\p{L}\p{M}\s]/gu, ' ').replace(/\s+/g, ' ') + ' ';
  const alias = { bangalore: 'Bengaluru', bombay: 'Mumbai', calcutta: 'Kolkata', madras: 'Chennai', 'राँची': 'Ranchi' };
  const match = Object.entries(alias).find(([name]) => words.includes(' ' + name + ' '));
  return match?.[1] || cities.find(city => city.aliases.some(name => words.includes(' ' + name + ' ')))?.name;
}

export function areaFilters(area) {
  if (!area) return {};
  return area === 'BIT Mesra' ? { q: 'Mesra' } : { city: area };
}
