# Amana RentalHub NG redesign checklist

Use the accompanying RentalHub screen audit shared in the project chat for all 280 counted layouts. The audit marks 28 larger redesigns, 235 possible smaller improvements and 17 check-only screens. Android and iOS share mobile source. Check the two platforms separately when testing on devices.

## Phase 1 — Finding a home

- [x] Web homepage redesign and Android/iOS Explore Homes source redesign from the preceding work.
- [x] Browse Properties on web, Android and iOS. Clear search and filter actions, results, and a visible property-request entry.
- [x] Property Details on web, Android and iOS. Adaptable photo layout and clear rent, location and key facts.
- [x] Create Property Request on web, Android and iOS. Clear form labels and fee status, with the existing consent, pricing and payment flow.
- [ ] Visual verification for live browsing, property media and the request form, including phone sizes, right-to-left text, and both mobile platforms.
- [ ] Release and device checks for the shared mobile changes when separately requested.

## Phase 2 — Sign-in, registration and payments

- [x] Sign-in and registration layouts, visible step progress, recovery, and agent/lawyer invitations on web and mobile.
- [x] Email and phone verification, account-status and staff checks, and photo/identity capture layout updates on web and mobile.
- [x] Payment presentation for registration, wallet funding and withdrawal, bank transfers, payment history and receipts. Kept the property request flow from Phase 1 and carried its shared checkout styling through Phase 2.
- [ ] Final automated checks and web visual verification.
- [ ] Mobile release and physical-device checks when separately requested.

## Phase 3 — Tenant and landlord work

- [ ] Tenant and Landlord dashboards. Check menus, cards and actions by role.
- [ ] My Properties and Create a Listing. Check drafts, address/GPS, maps, photos, clips, upload, and submission for review.
- [ ] Applications, saved homes, payments and rent tools, tenancy agreements, and service shortcuts.

## Phase 4 — Careers, support and protection

- [ ] Careers, volunteer application, and recruitment journeys.
- [ ] Customer Support, contact and WhatsApp widgets, Messages, notification bell and alerts.
- [ ] Incoming and active calls, video, paused video, screen sharing, and return to call.
- [ ] Dispute Details, Property Protection, case handovers, property condition, and public resolved cases.

## Phase 5 — Staff workspaces and the remaining audit

- [ ] Super Admin dashboard, analytics, staff identity, approvals, service queues, and reports.
- [ ] Support, finance, transport, fumigation, recruitment, lawyer, agent, state, zonal and LGA screens. Check each route and role from the screen audit.
- [ ] Marketing, SEO, product tour and commercials, public information and all other smaller-review and check-only rows in the screen audit.
- [ ] Confirm every audit row has been checked, completed, or left alone with a clear reason.

## Checks to repeat for each phase

- [ ] Check narrow mobile and desktop layouts, long translations, Arabic alignment, large text, keyboard access, and Reduce Motion.
- [ ] Check that menus, links, buttons, safe-area spacing, fields, saving, and back navigation behave as expected.
- [ ] Check empty, loading, offline, and error states. For signed-in screens, check with the proper role and data.
- [ ] Note test results and what remains unverified. Record web and mobile release status separately.
- [ ] Build an APK only after an explicit request.
