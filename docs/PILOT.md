# Samadhan pilot and internship review

## Recommendation

Start with **one campus, one reachable office and one complaint category**. A useful first pilot would let a student report an administrative delay and see who is handling it. Keep the service directory available where verified providers actually accept requests. Expand it one trade at a time. The two features have different owners, risks and success measures.

The public site showed one report and one listed provider during this review. That is enough to test discovery. It does not establish response rates or provider availability. This review used the live product, code and isolated tests. It did not include interviews with students or providers.

## What to change before inviting real cases

| Priority | What a person could experience today | Proposed rule | Acceptance test |
| --- | --- | --- | --- |
| First | A scholarship complaint can reveal a student's identity through the combination of institution, dates and free text, even when their name is hidden. | Default individual cases to private. Offer a separate redacted public summary, preview it, and keep permissions for public listing, office referral and social posting independent. Recheck permission before sending. | Withdraw permission while a message is queued. No new posts or emails leave. A public withdrawal disappears from search and share pages. Previously sent messages remain in the audit history with a removal request where available. |
| First | Requesting review records a timestamp. The student cannot tell who owns the next step. | Assign a moderator and a due date. Show requested, under review, waiting for details, sent, receipt confirmed, or delivery failed separately from the issue's status. Distinguish a simulated delivery from a real one. Confirm the recipient before releasing private details. | Double-clicking creates one request. If the provider times out after accepting a message, hold for reconciliation. Do not send a duplicate. An overdue request returns to the moderator queue. |
| First | Two students with identical titles can be treated as one case, while rewording the title can split the same public issue. | Keep individual cases independent. Suggest a public group using institution, topic, term and cohort. Let the reporter choose. Count support once per verified participant and keep office review available without votes. | Two students can join the same public topic without seeing each other's records. Closing one case leaves the other open. Different semesters remain distinct. |
| First | A reporter can credit an organisation with a resolution. | Label self-reported fixes separately. Require independent review of evidence before publishing partner credit. Give the reporter a way to contest a closure. | A self-reported fix does not increase verified impact. Reopening removes any verified credit until reconfirmed. |
| First | A new member can take meaningful actions before proving ownership of a contact channel. | Require one verified channel before voting or making a real booking. Verify changed numbers before disclosing them. Keep account recovery separate from newsletter and notification preferences. | An unverified number is never shown to a booking participant. An opted-out member can still recover the account. |

## Before expanding service bookings

1. **Check the actual service address.** The current dialog takes the city and state from the listing. A same-city address can be outside the provider's radius. Ask the customer to confirm their service area or drop a pin. Check the radius and any campus restrictions at request and acceptance. Show only a coarse area before acceptance. A point 12 km from a 5 km service must be rejected even if the city matches.
2. **Reserve both people in one calendar.** Current conflict checks separate customer and provider roles. Reserve both participant IDs for the entire interval in the booking transaction, including travel time where needed. Test one member offering and requesting a visit simultaneously, cancellation followed by rebooking, and two simultaneous requests from different devices.
3. **Separate a request from a price agreement.** A ride needs origin, destination and pickup time. A repair needs a visit fee, parts estimate and approval for extras. Pilot repairs first. Keep the displayed estimate, accepted quote and any changes as separate records. Payment goes directly to the provider. Never mark an off-platform payment as verified by Samadhan.
4. **Plan for missed visits and suspended providers.** Add no-show, dispute and reassignment paths. Give active bookings a contact cutoff and a deadline for follow-up. On suspension, stop new work, flag accepted visits for review and notify affected customers. A silent customer must not automatically validate the work. Keep reviews tied to confirmed jobs.

## How to judge the pilot

Track unique cases with an identified owner, median time to first human response, referrals with confirmed receipt, reporter-confirmed resolutions and reopened cases. For bookings, track searches with an available match, requests accepted, confirmed completions and no-shows. Show counts alongside percentages, exclude all practice and example records, and report missing data explicitly. Agree on response targets with the participating office before displaying a deadline.

## A three-minute internship demo

1. **Show a real user problem.** Switch English to Hindi on the issue feed. The same records stay visible. Show how a college complaint skips the map, then open a read-only example.
2. **Explain the state changes.** In the isolated preview, show duplicate submission handling, one review request, and a moderator reviewing an office referral. Explain why votes, consent, delivery and resolution are separate events. Keep external delivery disabled.
3. **Show a failure and recovery.** With two practice sessions, request a visit, accept it, cancel it and show the slot reopening. Explain which database constraint prevents simultaneous reservations and which cross-role gap is still open.
4. **Show engineering evidence.** Run the browser tests and demonstrate the animated neighbourhood, pause controls and reduced-motion fallback. Show the concurrent social draft test and why MongoDB indexes must be ready before accepting writes. Distinguish test results from real adoption.

### Code to walk through

- [General review requests](../server/src/modules/issues/generalIssue.service.js), [issue lifecycle](../server/src/modules/issues/issue.service.js) and [outreach eligibility](../server/src/modules/tiers/outreach.service.js)
- [Booking checks](../server/src/modules/bookings/booking.service.js) and [reservation indexes](../server/src/modules/bookings/booking.model.js)
- [Neighbourhood loading and controls](../client/src/components/landing/Neighbourhood.jsx), [scene and lighting](../client/src/components/landing/stage.js) and [browser journeys](../client/e2e/journeys.pw.js)
