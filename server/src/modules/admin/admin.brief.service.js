import { z } from 'zod';
import Issue, { hasDevanagari } from '../issues/issue.model.js';
import IssueFlag from './issueFlag.model.js';
import { localSuggestion } from '../issues/issue.assist.service.js';
import { requestStructuredText } from '../issues/structuredAi.service.js';
import { sanitizeIssueForContent } from '../social/sanitize.js';
import { outreachPolicy } from '../tiers/outreach.service.js';
import { ApiError } from '../../utils/apiResponse.js';
import { assertNoContactInfo } from '../../utils/contactGuard.util.js';

const brief = z.strictObject({
  summary: z.string().trim().min(12).max(360),
  questions: z.array(z.string().trim().min(8).max(180)).min(1).max(3),
});

// Read-only and invoked by a moderator. Decisions, flags, routing and delivery
// eligibility are computed by the application and never delegated to the model.
export async function buildReviewBrief(issueId, language) {
  const issue = await Issue.findById(issueId)
    .select('title description titleHi descriptionHi scope topic desiredOutcome reviewRequestedAt authorityManuallySet allowSocial isSample issueType location.city location.state category importance supporterCount thresholdTarget authorityId status tier explosionTriggered outreachDemo fundPaise')
    .lean();
  if (!issue) throw new ApiError('Issue not found.', 404, 'ISSUE_NOT_FOUND');

  const input = sanitizeIssueForContent(language === 'hi' ? {
    ...issue, title: issue.titleHi || issue.title, description: issue.descriptionHi || issue.description,
  } : issue);
  const hints = localSuggestion(input);
  const [flags, policy] = await Promise.all([
    IssueFlag.countDocuments({ issueId, dismissed: false }), outreachPolicy(issue, issue.scope === 'GENERAL' ? 'EMAIL' : 'SOCIAL'),
  ]);
  const checks = {
    flags, policy, assigned: !!issue.authorityId, missing: hints.missing,
    ...(issue.scope === 'GENERAL' && { general: true, requested: Boolean(issue.reviewRequestedAt) }),
    remaining: issue.scope === 'GENERAL' && !issue.allowSocial ? 0 : Math.max(0, (issue.thresholdTarget || 0) - issue.supporterCount),
  };
  const fallback = { source: 'LOCAL', summary: input.title, checks, questions: [] };

  try {
    const result = brief.parse(await requestStructuredText({
      input, schema: z.toJSONSchema(brief, { target: 'draft-7' }),
      instruction: 'Assist a human moderator in ' + (language === 'hi' ? 'Hindi using Devanagari' : 'English') +
        '. Summarise what a resident reports in one neutral sentence, explicitly as an unverified observation. ' +
        ('Suggest one to three specific questions to verify ' + (issue.scope === 'GENERAL' ?
          'the topic, impact or requested outcome. Never request a location, name, contact details, personal documents or identifiers. ' :
          'location, impact or evidence. ')) + 'Do not decide the outcome, make allegations, identify people, invent facts or suggest a recipient. Use only public information.',
    }));
    const values = [result.summary, ...result.questions];
    assertNoContactInfo(values);
    const known = new Set(JSON.stringify(input).match(/\p{N}+/gu) || []);
    if (values.some(text => /[@<>₹]/.test(text) || (language === 'hi' && !hasDevanagari(text)) ||
        text.match(/\p{N}+/gu)?.some(n => !known.has(n)))) return fallback;
    return { ...result, source: 'GEMINI', checks };
  } catch {
    return fallback;
  }
}
