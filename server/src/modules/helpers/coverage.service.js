import { ApiError } from '../../utils/apiResponse.js';

// A city, postcode, nearby map pin or phrase in a bio is insufficient evidence
// that a provider accepts campus visits. Coverage requires an explicit opt-in
// followed by a review of that exact listing.
const campus = /(?:\b(?:b\.?\s*i\.?\s*t\.?[\s,-]*)?mesra\b|(?:बी\.?\s*आई\.?\s*टी\.?[\s,-]*)?मेसरा|\b835215\b)/iu;
export const mentionsMesra = value => campus.test(value || '');
export const stripMesra = value => (value || '').replace(campus, ' ').replace(/(?:\bcampus\b|कैंपस|परिसर)/giu, ' ').trim();

export function checkCampusClaim(listing) {
  if (!listing.servesBitMesra) return;
  const location = listing.serviceLocation;
  if (location?.state !== 'Jharkhand' || !/^(?:ranchi|mesra|bit mesra|रांची|राँची|मेसरा)$/iu.test(location.city?.trim())) {
    throw new ApiError('Select the Ranchi service area for BIT Mesra.', 400, 'CAMPUS_LOCATION_REQUIRED');
  }
}

export function requireCampusCoverage(helper, serviceAddress) {
  if (!helper.servesBitMesra && (mentionsMesra(serviceAddress.address) || mentionsMesra(serviceAddress.city) || mentionsMesra(serviceAddress.pincode))) {
    throw new ApiError('This provider has no confirmed campus coverage.', 409, 'CAMPUS_COVERAGE_REQUIRED');
  }
}
