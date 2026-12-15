# Amana RentalHub NG redesign checklist

Use the [RentalHub screen audit](rentalhub-screen-audit.md) for all 280 counted layouts. The audit marks 28 larger redesigns, 235 possible smaller improvements and 17 check-only screens. Android and iOS share mobile source. Check the two platforms separately when testing on devices.

## Phase 1 — Finding a home

- [x] Web homepage redesign and Android/iOS Explore Homes source redesign from the preceding work.
- [x] Browse Properties on web, Android and iOS. Clear search and filter actions, results, and a visible property-request entry.
- [x] Property Details on web, Android and iOS. Adaptable photo layout and clear rent, location and key facts.
- [x] Create Property Request on web, Android and iOS. Clear form labels and fee status, with the existing consent, pricing and payment flow.
- [x] Web release bf13a9b. Verified the live request form and fee display, including 320px Arabic, and checked the details gallery on desktop and phone widths with a local sample. The live browse page returned zero listings at the time of the check.
- [x] Automated checks passed, including 387 web tests and 10 focused mobile tests plus the typography and navigation checks.
- [ ] Check the gallery on a live listing when one is available. No live payment or request was submitted during verification.
- [ ] Release and device checks for the shared mobile changes when separately requested. Current mobile source commit: ea81e24.

## Phase 2 — Sign-in, registration and payments

- [x] Sign-in and registration layouts, visible step progress, recovery, and agent/lawyer invitations on web and mobile.
- [x] Email and phone verification, account-status and staff checks, and photo/identity capture layout updates on web and mobile.
- [x] Payment presentation for registration, wallet funding and withdrawal, bank transfers, payment history and receipts. Kept the property request flow from Phase 1 and carried its shared checkout styling through Phase 2.
- [x] All 387 web tests passed. A final focused run passed 27 sign-in, registration, verification, capture and receipt tests. Mobile registration, language, typography and checkout checks passed.
- [x] Web release 337eba6. Visually verified live sign-in, 320px Arabic layout, registration progress, recovery, email verification without a token, and phone verification. Account and payment behavior was tested with fixtures.
- [ ] Verify live verification delivery, camera capture, and a real payment when a suitable test account and device are available. No account was created, code sent, photo taken, or payment submitted during the live visual check.
- [ ] Mobile release and physical-device checks when separately requested. Shared mobile source commit: a040af7.

## Phase 3 — Tenant and landlord work

- [x] Tenant and Landlord dashboards on web and shared mobile. Direct entry to Browse Properties for tenants and Add Property for landlords.
- [x] My Properties and Create a Listing on web and shared mobile. Grouped property controls and form steps. The web confirmation clearly says the listing was submitted for review.
- [x] Kept role-based routes for applications, saved homes, payments and rent tools, agreements, and service shortcuts through the dashboard update.
- [x] All 387 web tests passed. The 21 focused mobile checks and typography checks passed. The existing marketing tour check still reports a missing step target.
- [x] Web release 363bf56 built successfully. The live server returned the web app for Dashboard, My Properties and Add Property.
- [ ] Confirm live signed-in dashboards and listing submission on physical devices. No live listing, camera capture, or payment was submitted during this phase.
- [ ] Mobile release when separately requested. Shared mobile source commit: 52e7887.

## Phase 4 — Careers, support and protection

- [x] Careers and volunteer applications. Web layout respects Reduce Motion. Android and iOS show a separate form after Apply and a Back button to change roles. Corrected the English notice about unpaid volunteering.
- [x] Customer Support, support widgets, WhatsApp staff inbox, Messages, and notifications. Improved page order, layout, and access to controls. Existing ticket routes, search, unread counts and reply rules remain in use.
- [x] Call windows fit short screens more comfortably. Existing incoming and active calls, video pause, screen sharing and return-to-call behavior are covered by automated tests.
- [x] Dispute Details, Property Protection, case handovers, property condition reports, and public resolved cases. Kept the central dispute conversation and the existing public case privacy rules.
- [x] All 389 web tests and 97 focused mobile tests passed. Support centre, dispute alerts, customer catalogues and typography checks passed as well.
- [x] Website release bde3157 built successfully. All seven checked routes served the new build. Careers, Help & Support and Resolved Cases fit a 320px browser viewport. Confirmed that signed-out visitors see Sign in and WhatsApp options. The live volunteer filter showed no open opportunities; form and Back behavior passed automated tests.
- [ ] Signed-in browser and physical-device checks for calls, uploads and case actions. No live application, message, call, payment or case action was sent during verification.
- [ ] Mobile release when separately requested. Shared mobile source commit: 3338be7.

## Phase 5 — Staff workspaces and the remaining audit

- [x] Super Admin workspace, search and shortcuts. Improved the web controls and mobile workspace headings. Kept the existing analytics, staff identity, approval, service queue and report actions.
- [x] Shared staff layouts for support, finance, transport, fumigation, recruitment, lawyers, agents, state, zonal and LGA roles. Checked role routes and left permission rules in place.
- [x] Reviewed marketing, SEO, tour analytics, tour music, public information and commercials. Improved the media downloads entry and fixed tour stops for Marketing Agents and Zonal Support.
- [x] Completed the [source and route audit](rentalhub-screen-audit-results.md) for all 280 inventory entries. The report links every row to its source.
- [x] 389 web tests and 60 focused mobile tests passed. Tour checks passed for 33 roles. Mobile typography and the Super Admin Explore route checks passed.
- [x] Website releases 40da5a7 and 05ae8f9 built and went live. Seventeen staff and public URLs served the updated site. The signed-out Super Admin route required sign-in. At 320px, verified the commercials link, no sideways scrolling and playback of the flagship video. Corrected the public unlock text to keep contact in RentalHub.
- [ ] Signed-in browser and real Android/iOS checks for all staff roles, live data tables, cameras and service actions.
- [ ] Mobile release when requested. Shared mobile source commit: fda3d7d.

## Checks to repeat for each phase

- [ ] Check narrow mobile and desktop layouts, long translations, Arabic alignment, large text, keyboard access, and Reduce Motion.
- [ ] Check that menus, links, buttons, safe-area spacing, fields, saving, and back navigation behave as expected.
- [ ] Check empty, loading, offline, and error states. For signed-in screens, check with the proper role and data.
- [ ] Note test results and what remains unverified. Record web and mobile release status separately.
- [ ] Build an APK only after an explicit request.
