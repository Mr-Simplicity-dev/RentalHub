# Amana RentalHub NG screen audit

Review date: 15 December 2026. This inventory records the original design priorities. The [completed source audit](rentalhub-screen-audit-results.md) links each layout to its source and records which layouts changed. Live and device checks are tracked in the [redesign checklist](rentalhub-redesign-checklist.md).

## Count and scope

| Recommendation | Web | Shared Android/iOS | Total |
| --- | ---: | ---: | ---: |
| Larger redesign candidates | 14 | 14 | 28 |
| Review for focused polish | 96 | 139 | 235 |
| Check only | 10 | 7 | 17 |
| All counted screen layouts | 120 | 160 | 280 |

- The router declares 153 web routes and 518 mobile registrations. Many lead to the same layout. Redirects, menu wrappers and repeat registrations do not add to the layout count.
- The web list includes the two admin landing layouts selected by role. Android and iOS share the same mobile source. Tenant and landlord variations using one dashboard component count as one layout on each platform.
- A shared template can display several public information pages. Item details and role changes can also share a template. The count does not multiply layouts by the number of listings, users, tabs or form steps.
- Overlays and dashboard panels are listed separately below. The audit used the source for signed-in screens. Each role and device still needs a visual check during its design pass.
- “Review for focused polish” is a planning label. A screen can pass and need no edits. Keep primary journeys and permissions in place while improving the presentation.

## Layouts by area

### First impression and public information

14 web · 6 shared mobile

**Web**

- **Redesign** · Product Tour and Commercials (`PromoPage`)
- **Review for polish** · About Us (`AboutUs`) · Android app download (`AppLanding`) · Faq (`Faq`) · How It Works (`HowItWorks`) · Landlord Guide (`LandlordGuide`) · List Property (`ListProperty`) · Mobile App Page (`MobileAppPage`) · Pricing (`Pricing`)
- **Check only** · Homepage (`Home`) · Page not found (`NotFound`) · Privacy (`Privacy`) · QR Code Page (`QrCodePage`) · Terms (`Terms`)

**Android and iOS**

- **Review for polish** · About Us (`AboutUsScreen`) · Information, FAQs, How It Works, Pricing, Landlord Guide, Privacy, Terms and Nigeria directory template (`PublicInfoScreen`) · Native Tools (`NativeToolsScreen`) · Welcome (`WelcomeScreen`)
- **Check only** · Desktop-only feature notice (`DesktopOnlyScreen`) · Explore Homes (`HomeScreen`)

### Sign-in, registration and account checks

16 web · 19 shared mobile

**Web**

- **Redesign** · Login (`Login`) · Register (`Register`)
- **Review for polish** · Assisted Registration (`AssistedRegistration`) · Devices And Sessions (`DevicesAndSessions`) · Forgot Password (`ForgotPassword`) · My Staff Identity (`MyStaffIdentity`) · Profile (`Profile`) · Registration Payment (`RegistrationPayment`) · Reset Password (`ResetPassword`) · Verification Status (`VerificationStatus`) · Verify Staff (`VerifyStaff`)
- **Check only** · Accept Agent Invite (`AcceptAgentInvite`) · Accept Lawyer Invite (`AcceptLawyerInvite`) · Customer Google Sign In (`CustomerGoogleSignIn`) · Verify Email (`VerifyEmail`) · Verify Phone (`VerifyPhone`)

**Android and iOS**

- **Redesign** · Login (`LoginScreen`) · Register (`RegisterScreen`)
- **Review for polish** · Assisted Registration (`AssistedRegistrationScreen`) · Devices And Sessions (`DevicesAndSessionsScreen`) · Forgot Password (`ForgotPasswordScreen`) · Privacy Data (`PrivacyDataScreen`) · Profile (`ProfileScreen`) · Registration Payment (`RegistrationPaymentScreen`) · Reset Password (`ResetPasswordScreen`) · Security Devices (`SecurityDevicesScreen`) · Settings (`SettingsScreen`) · Staff Identity Entry (`StaffIdentityEntryScreen`) · Staff Identity Management (`StaffIdentityManagementScreen`) · Verification Status (`VerificationStatusScreen`) · Verify Staff (`VerifyStaffScreen`)
- **Check only** · Accept Agent Invite (`AcceptAgentInviteScreen`) · Accept Lawyer Invite (`AcceptLawyerInviteScreen`) · Verify Email (`VerifyEmailScreen`) · Verify Phone (`VerifyPhoneScreen`)

### Property search and requests

6 web · 6 shared mobile

**Web**

- **Redesign** · Browse Properties (includes Create Property Request) (`Properties`) · Property Details (`PropertyDetail`)
- **Review for polish** · Area Page (`AreaPage`) · Location Page (`LocationPage`) · Nigeria Page (`NigeriaPage`) · Saved Properties (`SavedProperties`)

**Android and iOS**

- **Redesign** · Browse Properties and Filters (`PropertyListScreen`) · Create Property Request (`PropertyAlertRequestScreen`) · Property Details (`PropertyDetailScreen`)
- **Review for polish** · Location Info (`LocationInfoScreen`) · Saved Properties (`SavedPropertiesScreen`)
- **Check only** · Staff Property Request Queue (`AdminPropertyRequestsScreen`)

### Dashboards, listings and inspections

11 web · 11 shared mobile

**Web**

- **Redesign** · Create a Listing (`AddProperty`) · My Properties (`MyProperties`) · Tenant and Landlord Dashboard (`Dashboard`)
- **Review for polish** · Admin Application Detail (`AdminApplicationDetail`) · Admin Applications (`AdminApplications`) · Admin Inspections (`AdminInspections`) · Admin Properties (`AdminProperties`) · Admin Property Detail (`AdminPropertyDetail`) · Agent Dashboard (`AgentDashboard`) · Applications (`Applications`) · Subscribed Properties (`SubscribedProperties`)

**Android and iOS**

- **Redesign** · Create a Listing (`AddPropertyScreen`) · My Properties (`MyPropertiesScreen`) · Tenant and Landlord Dashboard (`DashboardScreen`)
- **Review for polish** · Admin Applications (`AdminApplicationsScreen`) · Admin Inspections (`AdminInspectionsScreen`) · Admin Properties (`AdminPropertiesScreen`) · Admin Property Detail (`AdminPropertyDetailScreen`) · Agent Dashboard (`AgentDashboardScreen`) · Application Detail (`ApplicationDetailScreen`) · Applications (`ApplicationsScreen`) · Subscribed Properties (`SubscribedPropertiesScreen`)

### Money, rent and finance

11 web · 29 shared mobile

**Web**

- **Review for polish** · Admin Ledger (`AdminLedger`) · Agent Earnings Page (`AgentEarningsPage`) · Agent Withdrawal Page (`AgentWithdrawalPage`) · Financial Admin Dashboard (`FinancialAdminDashboard`) · Pay Rent On Behalf (`PayRentOnBehalf`) · Payment History (`PaymentHistory`) · Rent Calculator Page (`RentCalculatorPage`) · Request Rent Help (`RequestRentHelp`) · Subscribe (`Subscribe`) · Super Financial Admin Dashboard (`SuperFinancialAdminDashboard`) · Zonal Financial Admin Dashboard (`ZonalFinancialAdminDashboard`)

**Android and iOS**

- **Review for polish** · Admin Ledger (`AdminLedgerScreen`) · Agent Commission Admin (`AgentCommissionAdminScreen`) · Agent Earnings (`AgentEarningsScreen`) · Agent Withdrawals (`AgentWithdrawalsScreen`) · Finance State Admin (`FinanceStateAdminScreen`) · Financial Admin Dashboard (`FinancialAdminDashboardScreen`) · Financial Commissions (`FinancialCommissionsScreen`) · Financial Controls (`FinancialControlsScreen`) · Financial Revenue Report (`FinancialRevenueReportScreen`) · Financial Transactions (`FinancialTransactionsScreen`) · Financial Withdrawals (`FinancialWithdrawalsScreen`) · LGA Financial Admin Dashboard (`LgaFinancialAdminDashboardScreen`) · Pay Rent On Behalf (`PayRentOnBehalfScreen`) · Payment History (`PaymentHistoryScreen`) · Refund Request (`RefundRequestScreen`) · Refund Requests (`RefundRequestsScreen`) · Rent Calculator (`RentCalculatorScreen`) · Rent Calculator Fees Admin (`RentCalculatorFeesAdminScreen`) · Rent Savings Admin (`RentSavingsAdminScreen`) · Rent Savings Dashboard (`RentSavingsDashboardScreen`) · Rent Savings Setup Fees (`RentSavingsSetupFeesScreen`) · Request Rent Help (`RequestRentHelpScreen`) · Savings Goal Create (`SavingsGoalCreateScreen`) · Savings Goal Detail (`SavingsGoalDetailScreen`) · Savings Goal List (`SavingsGoalListScreen`) · State Admin Finance (`StateAdminFinanceScreen`) · Subscribe (`SubscribeScreen`) · Super Financial Admin Dashboard (`SuperFinancialAdminDashboardScreen`) · Zonal Financial Admin Dashboard (`ZonalFinancialAdminDashboardScreen`)

### Agreements, disputes and property protection

15 web · 20 shared mobile

**Web**

- **Redesign** · Dispute Details (`DisputeDetails`) · Property Protection (`PropertyProtection`)
- **Review for polish** · Admin Evidence Verifications (`AdminEvidenceVerifications`) · Admin Lawyer Invites (`AdminLawyerInvites`) · Assistance (`LegalSupport`) · Lawyer Dashboard (`LawyerDashboard`) · My Disputes (`MyDisputes`) · Property Condition Reports (`MyDamageReports`) · Resolved Dispute Cases (`Cases`) · State Lawyer Dashboard (`StateLawyerDashboard`) · Super Lawyer Dashboard (`SuperLawyerDashboard`) · Tenancy Agreement Detail (`TenancyAgreementDetail`) · Tenancy Agreements (`TenancyAgreements`) · Verify Case (`VerifyCase`) · Zonal Lawyer Dashboard (`ZonalLawyerDashboard`)

**Android and iOS**

- **Redesign** · Dispute Details (`DisputeDetailsScreen`) · Property Protection (`PropertyProtectionScreen`)
- **Review for polish** · Admin Appeals (`AdminAppealsScreen`) · Admin Evidence Verifications (`AdminEvidenceVerificationsScreen`) · Admin Lawyer Invites (`AdminLawyerInvitesScreen`) · Appeal Create (`AppealCreateScreen`) · Assistance (`LegalSupportScreen`) · Court Bundle (`CourtBundleScreen`) · Internal Lawyer Directory (`InternalLawyerDirectoryScreen`) · Lawyer Dashboard (`LawyerDashboardScreen`) · Legacy Assistance entry (`LawyersDirectoryScreen`) · My Appeals (`MyAppealsScreen`) · My Disputes (`MyDisputesScreen`) · Property Condition Reports (`MyDamageReportsScreen`) · State Lawyer Dashboard (`StateLawyerDashboardScreen`) · Super Lawyer Dashboard (`SuperLawyerDashboardScreen`) · Tenancy Agreement Detail (`TenancyAgreementDetailScreen`) · Tenancy Agreements (`TenancyAgreementsScreen`) · Verify Case (`VerifyCaseScreen`) · Zonal Lawyer Dashboard (`ZonalLawyerDashboardScreen`)

### Support, messages and alerts

10 web · 14 shared mobile

**Web**

- **Redesign** · Customer Support (`Support`) · Messages (`Messages`)
- **Review for polish** · LGA Support Dashboard (`LgaSupportAdminDashboard`) · National Support Dashboard (`SuperSupportAdminDashboard`) · State Support Admin Dashboard (`StateSupportAdminDashboard`) · Support Governance Panel (`SupportGovernancePanel`) · Support Languages (`SupportLanguages`) · Support Ticket Entry (`SupportTicketEntry`) · Whats App Support (`WhatsAppSupport`) · Zonal Support Admin Dashboard (`ZonalSupportAdminDashboard`)

**Android and iOS**

- **Redesign** · Customer Support (`SupportScreen`) · Messages (`MessagesScreen`)
- **Review for polish** · Activity Feed (`ActivityFeedScreen`) · Admin Pool (`AdminPoolScreen`) · Contact Support widget (`ContactWidgetScreen`) · Customer Support and Service Operations (`ServiceOperationsDashboardScreen`) · National Support Governance (`SuperAdminSupportGovernanceScreen`) · Notifications (`NotificationsScreen`) · Support Language (`SupportLanguageScreen`) · Support Ticket Detail (`SupportTicketDetailScreen`) · Support Tickets (`SupportTicketsScreen`) · Voice Monitor (`VoiceMonitorScreen`) · WhatsApp assistant (`WhatsAppBotScreen`) · WhatsApp staff inbox (`WhatsAppSupportScreen`)

### Transport, fumigation and tracking

20 web · 21 shared mobile

**Web**

- **Review for polish** · Driver Trip Console (`DriverTripConsole`) · Fumigation Cleaning Booking (`FumigationCleaningBooking`) · Fumigation Cleaning Booking Details (`FumigationCleaningBookingDetails`) · Fumigation Cleaning Bookings (`FumigationCleaningBookings`) · Fumigation Cleaning Catalog (`FumigationCleaningCatalog`) · Fumigation Cleaning Payment (`FumigationCleaningPayment`) · Fumigation Oversight Panel (`FumigationOversightPanel`) · Fumigation Team Console (`FumigationTeamConsole`) · LGA Fumigation Admin Dashboard (`LgaFumigationAdminDashboard`) · Service Tracking Centre (`ServiceTrackingCentre`) · State Fumigation Admin Dashboard (`StateFumigationAdminDashboard`) · Super Fumigation Admin Dashboard (`SuperFumigationAdminDashboard`) · Transportation Admin Dashboard (`TransportationAdminDashboard`) · Transportation Admin State Dashboard (`TransportationAdminStateDashboard`) · Transportation Admin Zonal Dashboard (`TransportationAdminZonalDashboard`) · Transportation Booking (`TransportationBooking`) · Transportation Booking Details (`TransportationBookingDetails`) · Transportation Bookings (`TransportationBookings`) · Transportation Payment (`TransportationPayment`) · Transportation Super Admin Dashboard (`TransportationSuperAdminDashboard`)

**Android and iOS**

- **Review for polish** · Admin Fumigation Dashboard (`AdminFumigationDashboardScreen`) · Admin Fumigation State Dashboard (`AdminFumigationStateDashboardScreen`) · Admin Transportation Dashboard (`AdminTransportationDashboardScreen`) · Admin Transportation State Dashboard (`AdminTransportationStateDashboardScreen`) · Fumigation Cleaning Booking (`FumigationCleaningBookingScreen`) · Fumigation Cleaning Booking Detail (`FumigationCleaningBookingDetailScreen`) · Fumigation Cleaning Bookings (`FumigationCleaningBookingsScreen`) · Fumigation Cleaning Catalog (`FumigationCleaningCatalogScreen`) · Fumigation Cleaning Payment (`FumigationCleaningPaymentScreen`) · Fumigation Compliance (`FumigationComplianceScreen`) · Fumigation Live Tracking (`FumigationLiveTrackingScreen`) · Service Bookings (`ServiceBookingsScreen`) · Service Tracking Centre (`ServiceTrackingCentreScreen`) · Super Admin Fumigation Dashboard (`SuperAdminFumigationDashboardScreen`) · Super Admin Transportation Dashboard (`SuperAdminTransportationDashboardScreen`) · Transport Workspace (`TransportWorkspaceScreen`) · Transportation Booking (`TransportationBookingScreen`) · Transportation Booking Detail (`TransportationBookingDetailScreen`) · Transportation Bookings (`TransportationBookingsScreen`) · Transportation Live Tracking (`TransportationLiveTrackingScreen`) · Transportation Payment (`TransportationPaymentScreen`)

### Careers, surveys and agents

5 web · 9 shared mobile

**Web**

- **Redesign** · Careers (`Careers`)
- **Review for polish** · Admin Agent Management (`AdminAgentManagement`) · Marketing Agent Dashboard (`MarketingAgentDashboard`) · Public Survey Page (`PublicSurveyPage`) · Recruitment Admin Dashboard (`RecruitmentAdminDashboard`)

**Android and iOS**

- **Redesign** · Careers (`CareersScreen`)
- **Review for polish** · Admin Agent Assignments (`AdminAgentAssignmentsScreen`) · Interview (`InterviewScreen`) · Marketing Agent (`MarketingAgentScreen`) · Public Survey (`PublicSurveyScreen`) · Recruitment Admin (`RecruitmentAdminScreen`) · Recruitment Application (`RecruitmentApplicationScreen`) · Survey (`SurveyScreen`) · Survey Analytics (`SurveyAnalyticsScreen`)

### Administration, safety and service oversight

9 web · 17 shared mobile

**Web**

- **Redesign** · Super Admin Dashboard (`SuperAdminDashboard`)
- **Review for polish** · Admin Compliance (`AdminCompliance`) · Admin Conduct (`AdminConduct`) · Admin Dashboard (`AdminDashboard`) · Admin User Detail (`AdminUserDetail`) · Admin Users (`AdminUsers`) · Admin Verifications (`AdminVerifications`) · Background Jobs (`BackgroundJobs`) · State Admin Dashboard (`StateAdminDashboard`)

**Android and iOS**

- **Redesign** · Super Admin Dashboard (`SuperAdminDashboardScreen`)
- **Review for polish** · Admin Accounts (`AdminAccountsScreen`) · Admin Compliance (`AdminComplianceScreen`) · Admin Conduct (`AdminConductScreen`) · Admin Dashboard (`AdminDashboardScreen`) · Admin Monitor (`AdminMonitorScreen`) · Admin User Detail (`AdminUserDetailScreen`) · Admin Users (`AdminUsersScreen`) · Admin Verifications (`AdminVerificationsScreen`) · Content Moderation Hub (`ContentModerationHub`) · Diaspora Desk (`DiasporaDeskScreen`) · Moderation Hub (`ModerationHubScreen`) · State Admin Dashboard (`StateAdminDashboardScreen`) · State Admin Migrations (`StateAdminMigrationsScreen`) · State Migration (`StateMigrationScreen`) · Zonal Admin (`ZonalAdminScreen`) · Zonal List (`ZonalListScreen`)

### Marketing, search visibility and tour tools

3 web · 8 shared mobile

**Web**

- **Review for polish** · SEO Dashboard (`SeoDashboard`) · Tour Analytics (`TourAnalytics`) · Tour Music Library (`TourMusicLibrary`)

**Android and iOS**

- **Review for polish** · Email Template Editor (`EmailTemplateEditorScreen`) · Marketing (`MarketingScreen`) · Marketing Builder (`MarketingBuilderScreen`) · Platform Ratings (`PlatformRatingsScreen`) · SEO Tools (`SeoToolsScreen`) · Super Admin SEO Dashboard (`SuperAdminSeoDashboardScreen`) · Tour Analytics (`TourAnalyticsScreen`) · WhatsApp Marketing (`WhatsappMarketingScreen`)

## Shared pieces outside the count

- Navigation and headers, tabs and sidebar, footer, modal sheet spacing, keyboard and accessibility focus, right-to-left layout, and Reduce Motion.
- Property cards, photo and video previews, the property listing capture steps, GPS and map, draft recovery, upload progress and review confirmation.
- Sign-in and registration steps, email and phone code prompts, admin verification prompts, passport photo and identity checks.
- Wallet funding and withdrawal, embedded Paystack, bank transfer proof, receipts, and payment success or failure states.
- Notification bell and message preview, WhatsApp and Contact Support widgets, incoming call and in-call screens, video and screen sharing.
- Dashboard sections such as Super Admin Analytics, property approvals and requests, customer support queues, reports, tabs and role-specific actions.
- Empty pages, errors, maintenance notices, offline messages, and first-time tours. The same pattern can be reused across many pages.

## Suggested sequence

1. Browse Properties, Property Details, and Create Property Request. These are the next screens a visitor sees after the new home screen.
2. Sign-in, registration, identity checks and payments. Keep the main actions visible and show each step clearly.
3. Tenant and landlord dashboards, My Properties and Create a Listing. Bring related tools together and make save, upload and review status easy to see.
4. Careers, support, messages, disputes and property protection. Make it easy to see what is waiting, who has the next action and what is finished.
5. Super Admin and staff screens. Apply a calm work layout to reports, queues, service dashboards, approvals and data tables. Reserve longer visual motion for public browsing.
