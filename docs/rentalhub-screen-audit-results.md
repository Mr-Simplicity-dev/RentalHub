# Screen audit results

All 280 inventory entries were matched to source and checked. This is a source and route audit, with browser and device checks recorded separately in the [redesign checklist](rentalhub-redesign-checklist.md).

The table shows whether a screen changed in this redesign or kept its layout after review. Signals such as loading, errors, and responsive layout were checked in the screen source when present. A nested entry may rely on its parent for those states.

The existing role rules and routes remain in force. A source check cannot show whether a particular signed-in account has data in production. Android and iOS share these screen files.

## First impression and public information

| Screen | Platform | Result | Source checks |
| --- | --- | --- | --- |
| [PromoPage](../client/src/pages/PromoPage.jsx) | Web | Updated in redesign | Router reference; responsive layout |
| [AboutUs](../client/src/pages/AboutUs.jsx) | Web | Kept after source review | Router reference; errors, responsive layout |
| [AppLanding](../client/src/pages/AppLanding.jsx) | Web | Kept after source review | Router reference; responsive layout |
| [Faq](../client/src/pages/Faq.jsx) | Web | Kept after source review | Router reference; errors, responsive layout |
| [HowItWorks](../client/src/pages/HowItWorks.jsx) | Web | Kept after source review | Router reference; errors, responsive layout |
| [LandlordGuide](../client/src/pages/LandlordGuide.jsx) | Web | Kept after source review | Router reference; errors, responsive layout |
| [ListProperty](../client/src/pages/ListProperty.jsx) | Web | Kept after source review | Router reference; errors, responsive layout |
| [MobileAppPage](../client/src/pages/MobileAppPage.jsx) | Web | Kept after source review | Router reference; errors, responsive layout |
| [Pricing](../client/src/pages/Pricing.jsx) | Web | Kept after source review | Router reference; errors, list/table, responsive layout |
| [Home](../client/src/pages/Home.jsx) | Web | Updated in redesign | Router reference; loading, errors, responsive layout |
| [NotFound](../client/src/pages/NotFound.jsx) | Web | Kept after source review | Router reference; simple or shared layout |
| [Privacy](../client/src/pages/Privacy.jsx) | Web | Kept after source review | Router reference; errors, responsive layout |
| [QrCodePage](../client/src/pages/QrCodePage.jsx) | Web | Kept after source review | Router reference; simple or shared layout |
| [Terms](../client/src/pages/Terms.jsx) | Web | Kept after source review | Router reference; loading, responsive layout |
| [AboutUsScreen](../RentalHubMobile/src/screens/shared/AboutUsScreen.js) | Android/iOS | Shared staff layout reviewed | Router reference; simple or shared layout |
| [PublicInfoScreen](../RentalHubMobile/src/screens/shared/PublicInfoScreen.js) | Android/iOS | Shared staff layout reviewed | Router reference; simple or shared layout |
| [NativeToolsScreen](../RentalHubMobile/src/screens/shared/NativeToolsScreen.js) | Android/iOS | Shared staff layout reviewed | Router reference; simple or shared layout |
| [WelcomeScreen](../RentalHubMobile/src/screens/auth/WelcomeScreen.js) | Android/iOS | Kept after source review | Router reference; errors, responsive layout |
| [DesktopOnlyScreen](../RentalHubMobile/src/screens/shared/DesktopOnlyScreen.js) | Android/iOS | Kept after source review | Router reference; errors |
| [HomeScreen](../RentalHubMobile/src/screens/home/HomeScreen.js) | Android/iOS | Updated in redesign | Router reference; loading, errors, list/table, responsive layout |

## Sign-in, registration and account checks

| Screen | Platform | Result | Source checks |
| --- | --- | --- | --- |
| [Login](../client/src/pages/Login.jsx) | Web | Updated in redesign | Router reference; loading, errors |
| [Register](../client/src/pages/Register.jsx) | Web | Updated in redesign | Router reference; loading, errors, responsive layout |
| [AssistedRegistration](../client/src/pages/admin/AssistedRegistration.jsx) | Web | Kept after source review | Router reference; loading, errors, responsive layout |
| [DevicesAndSessions](../client/src/pages/DevicesAndSessions.jsx) | Web | Kept after source review | Router reference; loading, errors, responsive layout |
| [ForgotPassword](../client/src/pages/ForgotPassword.jsx) | Web | Updated in redesign | Router reference; loading, errors |
| [MyStaffIdentity](../client/src/pages/MyStaffIdentity.jsx) | Web | Kept after source review | Router reference; simple or shared layout |
| [Profile](../client/src/pages/Profile.jsx) | Web | Updated in redesign | Router reference; loading, errors, responsive layout |
| [RegistrationPayment](../client/src/pages/RegistrationPayment.jsx) | Web | Updated in redesign | Router reference; loading, errors |
| [ResetPassword](../client/src/pages/ResetPassword.jsx) | Web | Updated in redesign | Router reference; loading, errors |
| [VerificationStatus](../client/src/pages/VerificationStatus.jsx) | Web | Updated in redesign | Router reference; errors, responsive layout |
| [VerifyStaff](../client/src/pages/VerifyStaff.jsx) | Web | Updated in redesign | Router reference; loading, errors, responsive layout |
| [AcceptAgentInvite](../client/src/pages/AcceptAgentInvite.jsx) | Web | Updated in redesign | Router reference; loading, errors |
| [AcceptLawyerInvite](../client/src/pages/AcceptLawyerInvite.jsx) | Web | Updated in redesign | Router reference; loading, errors |
| [CustomerGoogleSignIn](../client/src/pages/CustomerGoogleSignIn.jsx) | Web | Updated in redesign | Router reference; loading, errors |
| [VerifyEmail](../client/src/pages/VerifyEmail.jsx) | Web | Updated in redesign | Router reference; errors |
| [VerifyPhone](../client/src/pages/VerifyPhone.jsx) | Web | Updated in redesign | Router reference; loading, errors |
| [LoginScreen](../RentalHubMobile/src/screens/auth/LoginScreen.js) | Android/iOS | Updated in redesign | Router reference; loading, errors, responsive layout |
| [RegisterScreen](../RentalHubMobile/src/screens/auth/RegisterScreen.js) | Android/iOS | Updated in redesign | Router reference; loading, errors, responsive layout |
| [AssistedRegistrationScreen](../RentalHubMobile/src/screens/admin/AssistedRegistrationScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors |
| [DevicesAndSessionsScreen](../RentalHubMobile/src/screens/shared/DevicesAndSessionsScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors, responsive layout |
| [ForgotPasswordScreen](../RentalHubMobile/src/screens/auth/ForgotPasswordScreen.js) | Android/iOS | Updated in redesign | Router reference; loading, errors |
| [PrivacyDataScreen](../RentalHubMobile/src/screens/shared/PrivacyDataScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors |
| [ProfileScreen](../RentalHubMobile/src/screens/dashboard/ProfileScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors, responsive layout |
| [RegistrationPaymentScreen](../RentalHubMobile/src/screens/auth/RegistrationPaymentScreen.js) | Android/iOS | Updated in redesign | Router reference; loading, errors, responsive layout |
| [ResetPasswordScreen](../RentalHubMobile/src/screens/auth/ResetPasswordScreen.js) | Android/iOS | Updated in redesign | Router reference; loading, errors |
| [SecurityDevicesScreen](../RentalHubMobile/src/screens/admin/SecurityDevicesScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors |
| [SettingsScreen](../RentalHubMobile/src/screens/settings/SettingsScreen.js) | Android/iOS | Shared staff layout reviewed | Router reference; errors, responsive layout |
| [StaffIdentityEntryScreen](../RentalHubMobile/src/screens/admin/StaffIdentityManagementScreen.js) | Android/iOS | Updated in redesign | Router reference; loading, errors, list/table, responsive layout |
| [StaffIdentityManagementScreen](../RentalHubMobile/src/screens/admin/StaffIdentityManagementScreen.js) | Android/iOS | Updated in redesign | Router reference; loading, errors, list/table, responsive layout |
| [VerificationStatusScreen](../RentalHubMobile/src/screens/shared/VerificationStatusScreen.js) | Android/iOS | Updated in redesign | Router reference; loading, errors, responsive layout |
| [VerifyStaffScreen](../RentalHubMobile/src/screens/shared/VerifyStaffScreen.js) | Android/iOS | Updated in redesign | Router reference; loading, errors, responsive layout |
| [AcceptAgentInviteScreen](../RentalHubMobile/src/screens/auth/AcceptAgentInviteScreen.js) | Android/iOS | Updated in redesign | Router reference; loading, errors |
| [AcceptLawyerInviteScreen](../RentalHubMobile/src/screens/auth/AcceptLawyerInviteScreen.js) | Android/iOS | Updated in redesign | Router reference; loading, errors |
| [VerifyEmailScreen](../RentalHubMobile/src/screens/auth/VerifyEmailScreen.js) | Android/iOS | Updated in redesign | Router reference; loading, errors |
| [VerifyPhoneScreen](../RentalHubMobile/src/screens/auth/VerifyPhoneScreen.js) | Android/iOS | Updated in redesign | Router reference; loading, errors |

## Property search and requests

| Screen | Platform | Result | Source checks |
| --- | --- | --- | --- |
| [Properties](../client/src/pages/Properties.jsx) | Web | Updated in redesign | Router reference; loading, errors, responsive layout |
| [PropertyDetail](../client/src/pages/PropertyDetail.jsx) | Web | Updated in redesign | Router reference; loading, errors, responsive layout |
| [AreaPage](../client/src/pages/AreaPage.jsx) | Web | Kept after source review | Router reference; loading, errors, responsive layout |
| [LocationPage](../client/src/pages/LocationPage.jsx) | Web | Kept after source review | Router reference; loading, errors, responsive layout |
| [NigeriaPage](../client/src/pages/NigeriaPage.jsx) | Web | Kept after source review | Router reference; loading, errors, responsive layout |
| [SavedProperties](../client/src/pages/SavedProperties.jsx) | Web | Kept after source review | Router reference; loading, errors |
| [PropertyListScreen](../RentalHubMobile/src/screens/home/PropertyListScreen.js) | Android/iOS | Updated in redesign | Router reference; loading, errors, list/table, responsive layout |
| [PropertyAlertRequestScreen](../RentalHubMobile/src/screens/home/PropertyAlertRequestScreen.js) | Android/iOS | Updated in redesign | Router reference; loading, errors, responsive layout |
| [PropertyDetailScreen](../RentalHubMobile/src/screens/home/PropertyDetailScreen.js) | Android/iOS | Updated in redesign | Router reference; loading, errors, responsive layout |
| [LocationInfoScreen](../RentalHubMobile/src/screens/home/LocationInfoScreen.js) | Android/iOS | Shared staff layout reviewed | Router reference; loading, errors |
| [SavedPropertiesScreen](../RentalHubMobile/src/screens/dashboard/SavedPropertiesScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors, list/table, responsive layout |
| [AdminPropertyRequestsScreen](../RentalHubMobile/src/screens/admin/AdminPropertyRequestsScreen.js) | Android/iOS | Shared staff layout reviewed | Router reference; simple or shared layout |

## Dashboards, listings and inspections

| Screen | Platform | Result | Source checks |
| --- | --- | --- | --- |
| [AddProperty](../client/src/pages/AddProperty.jsx) | Web | Updated in redesign | Router reference; loading, errors, responsive layout |
| [MyProperties](../client/src/pages/MyProperties.jsx) | Web | Updated in redesign | Router reference; loading, errors |
| [Dashboard](../client/src/pages/Dashboard.jsx) | Web | Updated in redesign | Router reference; loading, errors, responsive layout |
| [AdminApplicationDetail](../client/src/pages/admin/AdminApplicationDetail.jsx) | Web | Kept after source review | Router reference; loading, errors, responsive layout |
| [AdminApplications](../client/src/pages/admin/AdminApplications.jsx) | Web | Kept after source review | Router reference; loading, errors, list/table, responsive layout |
| [AdminInspections](../client/src/pages/admin/AdminInspections.jsx) | Web | Kept after source review | Router reference; loading, errors, list/table, responsive layout |
| [AdminProperties](../client/src/pages/admin/AdminProperties.jsx) | Web | Kept after source review | Router reference; loading, errors, list/table, responsive layout |
| [AdminPropertyDetail](../client/src/pages/admin/AdminPropertyDetail.jsx) | Web | Kept after source review | Router reference; loading, errors, responsive layout |
| [AgentDashboard](../client/src/pages/agent/AgentDashboard.jsx) | Web | Updated in redesign | Router reference; loading, errors, responsive layout |
| [Applications](../client/src/pages/Applications.jsx) | Web | Kept after source review | Router reference; loading, errors, responsive layout |
| [SubscribedProperties](../client/src/pages/SubscribedProperties.jsx) | Web | Kept after source review | Router reference; loading, errors, responsive layout |
| [AddPropertyScreen](../RentalHubMobile/src/screens/dashboard/AddPropertyScreen.js) | Android/iOS | Updated in redesign | Router reference; loading, errors, responsive layout |
| [MyPropertiesScreen](../RentalHubMobile/src/screens/dashboard/MyPropertiesScreen.js) | Android/iOS | Updated in redesign | Router reference; loading, errors, list/table, responsive layout |
| [DashboardScreen](../RentalHubMobile/src/screens/dashboard/DashboardScreen.js) | Android/iOS | Updated in redesign | Router reference; loading, errors, responsive layout |
| [AdminApplicationsScreen](../RentalHubMobile/src/screens/admin/AdminApplicationsScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors |
| [AdminInspectionsScreen](../RentalHubMobile/src/screens/admin/AdminInspectionsScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors, responsive layout |
| [AdminPropertiesScreen](../RentalHubMobile/src/screens/admin/AdminPropertiesScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors |
| [AdminPropertyDetailScreen](../RentalHubMobile/src/screens/admin/AdminPropertyDetailScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors |
| [AgentDashboardScreen](../RentalHubMobile/src/screens/agent/AgentDashboardScreen.js) | Android/iOS | Shared staff layout reviewed | Router reference; errors |
| [ApplicationDetailScreen](../RentalHubMobile/src/screens/applications/ApplicationDetailScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors, responsive layout |
| [ApplicationsScreen](../RentalHubMobile/src/screens/applications/ApplicationsScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors, list/table, responsive layout |
| [SubscribedPropertiesScreen](../RentalHubMobile/src/screens/shared/SubscribedPropertiesScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors, list/table, responsive layout |

## Money, rent and finance

| Screen | Platform | Result | Source checks |
| --- | --- | --- | --- |
| [AdminLedger](../client/src/pages/admin/AdminLedger.jsx) | Web | Kept after source review | Router reference; loading, errors |
| [AgentEarningsPage](../client/src/pages/agent/AgentEarningsPage.jsx) | Web | Kept after source review | Router reference; loading, errors, list/table, responsive layout |
| [AgentWithdrawalPage](../client/src/pages/agent/AgentWithdrawalPage.jsx) | Web | Kept after source review | Router reference; loading, errors, responsive layout |
| [FinancialAdminDashboard](../client/src/pages/admin/FinancialAdminDashboard.jsx) | Web | Shared staff layout reviewed | Router reference; loading, errors, list/table, responsive layout |
| [PayRentOnBehalf](../client/src/pages/PayRentOnBehalf.jsx) | Web | Kept after source review | Router reference; loading, errors |
| [PaymentHistory](../client/src/pages/PaymentHistory.jsx) | Web | Updated in redesign | Router reference; loading, errors, responsive layout |
| [RentCalculatorPage](../client/src/pages/RentCalculatorPage.jsx) | Web | Kept after source review | Router reference; simple or shared layout |
| [RequestRentHelp](../client/src/pages/RequestRentHelp.jsx) | Web | Kept after source review | Router reference; loading, errors |
| [Subscribe](../client/src/pages/Subscribe.jsx) | Web | Kept after source review | Router reference; loading, errors, responsive layout |
| [SuperFinancialAdminDashboard](../client/src/pages/admin/SuperFinancialAdminDashboard.jsx) | Web | Shared staff layout reviewed | Router reference; loading, errors, list/table, responsive layout |
| [ZonalFinancialAdminDashboard](../client/src/pages/admin/ZonalFinancialAdminDashboard.jsx) | Web | Shared staff layout reviewed | Router reference; loading, errors, list/table, responsive layout |
| [AdminLedgerScreen](../RentalHubMobile/src/screens/admin/AdminLedgerScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors |
| [AgentCommissionAdminScreen](../RentalHubMobile/src/screens/shared/AgentCommissionAdminScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors, responsive layout |
| [AgentEarningsScreen](../RentalHubMobile/src/screens/agent/AgentEarningsScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors, responsive layout |
| [AgentWithdrawalsScreen](../RentalHubMobile/src/screens/agent/AgentWithdrawalsScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors, responsive layout |
| [FinanceStateAdminScreen](../RentalHubMobile/src/screens/shared/FinanceStateAdminScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors |
| [FinancialAdminDashboardScreen](../RentalHubMobile/src/screens/financial-admin/FinancialAdminDashboardScreen.js) | Android/iOS | Shared staff layout reviewed | Router reference; loading, errors |
| [FinancialCommissionsScreen](../RentalHubMobile/src/screens/financial-admin/FinancialCommissionsScreen.js) | Android/iOS | Kept after source review | Router reference; errors |
| [FinancialControlsScreen](../RentalHubMobile/src/screens/financial-admin/FinancialControlsScreen.js) | Android/iOS | Shared staff layout reviewed | Router reference; loading, errors, responsive layout |
| [FinancialRevenueReportScreen](../RentalHubMobile/src/screens/financial-admin/FinancialRevenueReportScreen.js) | Android/iOS | Kept after source review | Router reference; errors, responsive layout |
| [FinancialTransactionsScreen](../RentalHubMobile/src/screens/financial-admin/FinancialTransactionsScreen.js) | Android/iOS | Kept after source review | Router reference; errors, responsive layout |
| [FinancialWithdrawalsScreen](../RentalHubMobile/src/screens/financial-admin/FinancialWithdrawalsScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors |
| [LgaFinancialAdminDashboardScreen](../RentalHubMobile/src/screens/financial-admin/LgaFinancialAdminDashboardScreen.js) | Android/iOS | Shared staff layout reviewed | Router reference; loading, errors |
| [PayRentOnBehalfScreen](../RentalHubMobile/src/screens/shared/PayRentOnBehalfScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors, responsive layout |
| [PaymentHistoryScreen](../RentalHubMobile/src/screens/dashboard/PaymentHistoryScreen.js) | Android/iOS | Updated in redesign | Router reference; loading, errors, list/table, responsive layout |
| [RefundRequestScreen](../RentalHubMobile/src/screens/shared/RefundRequestScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors |
| [RefundRequestsScreen](../RentalHubMobile/src/screens/shared/RefundRequestsScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors |
| [RentCalculatorScreen](../RentalHubMobile/src/screens/rent-savings/RentCalculatorScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors |
| [RentCalculatorFeesAdminScreen](../RentalHubMobile/src/screens/shared/RentCalculatorFeesAdminScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors, responsive layout |
| [RentSavingsAdminScreen](../RentalHubMobile/src/screens/shared/RentSavingsAdminScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors |
| [RentSavingsDashboardScreen](../RentalHubMobile/src/screens/rent-savings/RentSavingsDashboardScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors, responsive layout |
| [RentSavingsSetupFeesScreen](../RentalHubMobile/src/screens/shared/RentSavingsSetupFeesScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors, responsive layout |
| [RequestRentHelpScreen](../RentalHubMobile/src/screens/shared/RequestRentHelpScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors, responsive layout |
| [SavingsGoalCreateScreen](../RentalHubMobile/src/screens/rent-savings/SavingsGoalCreateScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors |
| [SavingsGoalDetailScreen](../RentalHubMobile/src/screens/rent-savings/SavingsGoalDetailScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors |
| [SavingsGoalListScreen](../RentalHubMobile/src/screens/rent-savings/SavingsGoalListScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors |
| [StateAdminFinanceScreen](../RentalHubMobile/src/screens/shared/StateAdminFinanceScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors, responsive layout |
| [SubscribeScreen](../RentalHubMobile/src/screens/dashboard/SubscribeScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors, responsive layout |
| [SuperFinancialAdminDashboardScreen](../RentalHubMobile/src/screens/admin/SuperFinancialAdminDashboardScreen.js) | Android/iOS | Shared staff layout reviewed | Router reference; loading, errors |
| [ZonalFinancialAdminDashboardScreen](../RentalHubMobile/src/screens/financial-admin/ZonalFinancialAdminDashboardScreen.js) | Android/iOS | Shared staff layout reviewed | Router reference; loading, errors |

## Agreements, disputes and property protection

| Screen | Platform | Result | Source checks |
| --- | --- | --- | --- |
| [DisputeDetails](../client/src/pages/DisputeDetails.jsx) | Web | Updated in redesign | Router reference; loading, errors, responsive layout |
| [PropertyProtection](../client/src/pages/PropertyProtection.jsx) | Web | Updated in redesign | Router reference; loading, errors, responsive layout |
| [AdminEvidenceVerifications](../client/src/pages/admin/AdminEvidenceVerifications.jsx) | Web | Kept after source review | Router reference; loading, errors, list/table, responsive layout |
| [AdminLawyerInvites](../client/src/pages/admin/AdminLawyerInvites.jsx) | Web | Kept after source review | Router reference; simple or shared layout |
| [LegalSupport](../client/src/pages/LawyersDirectory.jsx) | Web | Kept after source review | Router reference; loading, errors |
| [LawyerDashboard](../client/src/pages/lawyer/LawyerDashboard.jsx) | Web | Shared staff layout reviewed | Router reference; loading, errors, responsive layout |
| [MyDisputes](../client/src/pages/MyDisputes.jsx) | Web | Updated in redesign | Router reference; loading, errors, responsive layout |
| [MyDamageReports](../client/src/pages/MyDamageReports.jsx) | Web | Updated in redesign | Router reference; loading, errors, responsive layout |
| [Cases](../client/src/pages/Cases.jsx) | Web | Updated in redesign | Router reference; simple or shared layout |
| [StateLawyerDashboard](../client/src/pages/lawyer/StateLawyerDashboard.jsx) | Web | Shared staff layout reviewed | Router reference; simple or shared layout |
| [SuperLawyerDashboard](../client/src/pages/lawyer/SuperLawyerDashboard.jsx) | Web | Shared staff layout reviewed | Router reference; simple or shared layout |
| [TenancyAgreementDetail](../client/src/pages/TenancyAgreementDetail.jsx) | Web | Kept after source review | Router reference; loading, errors, responsive layout |
| [TenancyAgreements](../client/src/pages/TenancyAgreements.jsx) | Web | Kept after source review | Router reference; loading, errors, responsive layout |
| [VerifyCase](../client/src/pages/VerifyCase.jsx) | Web | Kept after source review | Router reference; loading, errors, responsive layout |
| [ZonalLawyerDashboard](../client/src/pages/lawyer/ZonalLawyerDashboard.jsx) | Web | Shared staff layout reviewed | Router reference; simple or shared layout |
| [DisputeDetailsScreen](../RentalHubMobile/src/screens/lawyer/DisputeDetailsScreen.js) | Android/iOS | Updated in redesign | Router reference; loading, errors, responsive layout |
| [PropertyProtectionScreen](../RentalHubMobile/src/screens/shared/PropertyProtectionScreen.js) | Android/iOS | Updated in redesign | Router reference; loading, errors, responsive layout |
| [AdminAppealsScreen](../RentalHubMobile/src/screens/admin/AdminAppealsScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors, responsive layout |
| [AdminEvidenceVerificationsScreen](../RentalHubMobile/src/screens/admin/AdminEvidenceVerificationsScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors |
| [AdminLawyerInvitesScreen](../RentalHubMobile/src/screens/admin/AdminLawyerInvitesScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors |
| [AppealCreateScreen](../RentalHubMobile/src/screens/shared/AppealCreateScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors |
| [LegalSupportScreen](../RentalHubMobile/src/screens/legal/LegalSupportScreen.js) | Android/iOS | Shared staff layout reviewed | Router reference; loading, errors |
| [CourtBundleScreen](../RentalHubMobile/src/screens/shared/CourtBundleScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors |
| [InternalLawyerDirectoryScreen](../RentalHubMobile/src/screens/legal/InternalLawyerDirectoryScreen.js) | Android/iOS | Shared staff layout reviewed | Router reference; loading, errors |
| [LawyerDashboardScreen](../RentalHubMobile/src/screens/lawyer/LawyerDashboardScreen.js) | Android/iOS | Updated in redesign | Router reference; loading, errors, list/table, responsive layout |
| [LawyersDirectoryScreen](../RentalHubMobile/src/screens/legal/LawyersDirectoryScreen.js) | Android/iOS | Shared staff layout reviewed | Router reference; simple or shared layout |
| [MyAppealsScreen](../RentalHubMobile/src/screens/shared/MyAppealsScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors |
| [MyDisputesScreen](../RentalHubMobile/src/screens/shared/MyDisputesScreen.js) | Android/iOS | Updated in redesign | Router reference; loading, errors, list/table, responsive layout |
| [MyDamageReportsScreen](../RentalHubMobile/src/screens/shared/MyDamageReportsScreen.js) | Android/iOS | Updated in redesign | Router reference; loading, errors, list/table, responsive layout |
| [StateLawyerDashboardScreen](../RentalHubMobile/src/screens/lawyer/StateLawyerDashboardScreen.js) | Android/iOS | Shared staff layout reviewed | Router reference; loading, errors |
| [SuperLawyerDashboardScreen](../RentalHubMobile/src/screens/lawyer/SuperLawyerDashboardScreen.js) | Android/iOS | Shared staff layout reviewed | Router reference; loading, errors |
| [TenancyAgreementDetailScreen](../RentalHubMobile/src/screens/tenancy/TenancyAgreementDetailScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors, responsive layout |
| [TenancyAgreementsScreen](../RentalHubMobile/src/screens/tenancy/TenancyAgreementsScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors, list/table, responsive layout |
| [VerifyCaseScreen](../RentalHubMobile/src/screens/shared/VerifyCaseScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors |
| [ZonalLawyerDashboardScreen](../RentalHubMobile/src/screens/lawyer/ZonalLawyerDashboardScreen.js) | Android/iOS | Shared staff layout reviewed | Router reference; loading, errors |

## Support, messages and alerts

| Screen | Platform | Result | Source checks |
| --- | --- | --- | --- |
| [Support](../client/src/pages/Support.jsx) | Web | Updated in redesign | Router reference; loading, errors, responsive layout |
| [Messages](../client/src/pages/Messages.jsx) | Web | Updated in redesign | Router reference; loading, errors, responsive layout |
| [LgaSupportAdminDashboard](../client/src/pages/admin/LgaSupportAdminDashboard.jsx) | Web | Updated in redesign | Router reference; loading, errors, responsive layout |
| [SuperSupportAdminDashboard](../client/src/pages/admin/SuperSupportAdminDashboard.jsx) | Web | Updated in redesign | Router reference; loading, errors, list/table, responsive layout |
| [StateSupportAdminDashboard](../client/src/pages/admin/StateSupportAdminDashboard.jsx) | Web | Updated in redesign | Router reference; loading, errors, responsive layout |
| [SupportGovernancePanel](../client/src/components/admin/SupportGovernancePanel.jsx) | Web | Kept after source review | Router reference; loading, errors, responsive layout |
| [SupportLanguages](../client/src/pages/admin/SupportLanguages.jsx) | Web | Kept after source review | Router reference; simple or shared layout |
| [SupportTicketEntry](../client/src/pages/SupportTicketEntry.jsx) | Web | Kept after source review | Router reference; loading, errors |
| [WhatsAppSupport](../client/src/pages/admin/WhatsAppSupport.jsx) | Web | Updated in redesign | Router reference; loading, errors, responsive layout |
| [ZonalSupportAdminDashboard](../client/src/pages/admin/ZonalSupportAdminDashboard.jsx) | Web | Updated in redesign | Router reference; loading, errors, responsive layout |
| [SupportScreen](../RentalHubMobile/src/screens/shared/SupportScreen.js) | Android/iOS | Updated in redesign | Router reference; errors |
| [MessagesScreen](../RentalHubMobile/src/screens/messages/MessagesScreen.js) | Android/iOS | Updated in redesign | Router reference; loading, errors, list/table, responsive layout |
| [ActivityFeedScreen](../RentalHubMobile/src/screens/service-admin/ActivityFeedScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors, list/table |
| [AdminPoolScreen](../RentalHubMobile/src/screens/service-admin/AdminPoolScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors, list/table |
| [ContactWidgetScreen](../RentalHubMobile/src/screens/shared/ContactWidgetScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors, responsive layout |
| [ServiceOperationsDashboardScreen](../RentalHubMobile/src/screens/service-admin/ServiceOperationsDashboardScreen.js) | Android/iOS | Updated in redesign | Router reference; loading, errors |
| [SuperAdminSupportGovernanceScreen](../RentalHubMobile/src/screens/admin/SuperAdminSupportGovernanceScreen.js) | Android/iOS | Shared staff layout reviewed | Router reference; loading, errors, list/table |
| [NotificationsScreen](../RentalHubMobile/src/screens/dashboard/NotificationsScreen.js) | Android/iOS | Updated in redesign | Router reference; loading, errors, list/table, responsive layout |
| [SupportLanguageScreen](../RentalHubMobile/src/screens/shared/SupportLanguageScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors, responsive layout |
| [SupportTicketDetailScreen](../RentalHubMobile/src/screens/service-admin/SupportTicketDetailScreen.js) | Android/iOS | Shared staff layout reviewed | Router reference; loading, errors, responsive layout |
| [SupportTicketsScreen](../RentalHubMobile/src/screens/service-admin/SupportTicketsScreen.js) | Android/iOS | Shared staff layout reviewed | Router reference; loading, errors |
| [VoiceMonitorScreen](../RentalHubMobile/src/screens/shared/VoiceMonitorScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors, responsive layout |
| [WhatsAppBotScreen](../RentalHubMobile/src/screens/shared/WhatsAppBotScreen.js) | Android/iOS | Kept after source review | Router reference; errors, responsive layout |
| [WhatsAppSupportScreen](../RentalHubMobile/src/screens/shared/WhatsAppSupportScreen.js) | Android/iOS | Updated in redesign | Router reference; loading, errors, responsive layout |

## Transport, fumigation and tracking

| Screen | Platform | Result | Source checks |
| --- | --- | --- | --- |
| [DriverTripConsole](../client/src/pages/driver/DriverTripConsole.jsx) | Web | Kept after source review | Router reference; loading, errors, responsive layout |
| [FumigationCleaningBooking](../client/src/pages/FumigationCleaningBooking.jsx) | Web | Kept after source review | Router reference; loading, errors, responsive layout |
| [FumigationCleaningBookingDetails](../client/src/pages/FumigationCleaningBookingDetails.jsx) | Web | Kept after source review | Router reference; loading, errors, responsive layout |
| [FumigationCleaningBookings](../client/src/pages/FumigationCleaningBookings.jsx) | Web | Kept after source review | Router reference; loading, errors, list/table, responsive layout |
| [FumigationCleaningCatalog](../client/src/components/fumigation/FumigationCleaningCatalog.jsx) | Web | Kept after source review | Router reference; loading, errors, responsive layout |
| [FumigationCleaningPayment](../client/src/pages/FumigationCleaningPayment.jsx) | Web | Kept after source review | Router reference; loading, errors, responsive layout |
| [FumigationOversightPanel](../client/src/components/admin/FumigationOversightPanel.jsx) | Web | Kept after source review | Router reference; loading, errors, list/table, responsive layout |
| [FumigationTeamConsole](../client/src/pages/fumigation/FumigationTeamConsole.jsx) | Web | Kept after source review | Router reference; loading, errors, responsive layout |
| [LgaFumigationAdminDashboard](../client/src/pages/admin/LgaFumigationAdminDashboard.jsx) | Web | Shared staff layout reviewed | Router reference; simple or shared layout |
| [ServiceTrackingCentre](../client/src/pages/ServiceTrackingCentre.jsx) | Web | Kept after source review | Router reference; loading, errors, responsive layout |
| [StateFumigationAdminDashboard](../client/src/pages/admin/StateFumigationAdminDashboard.jsx) | Web | Shared staff layout reviewed | Router reference; simple or shared layout |
| [SuperFumigationAdminDashboard](../client/src/pages/admin/SuperFumigationAdminDashboard.jsx) | Web | Updated in redesign | Router reference; loading, errors, list/table, responsive layout |
| [TransportationAdminDashboard](../client/src/pages/admin/TransportationAdminDashboard.jsx) | Web | Shared staff layout reviewed | Router reference; loading, errors, responsive layout |
| [TransportationAdminStateDashboard](../client/src/pages/admin/TransportationAdminStateDashboard.jsx) | Web | Shared staff layout reviewed | Router reference; loading, errors, responsive layout |
| [TransportationAdminZonalDashboard](../client/src/pages/admin/TransportationAdminZonalDashboard.jsx) | Web | Shared staff layout reviewed | Router reference; loading, errors, list/table, responsive layout |
| [TransportationBooking](../client/src/pages/TransportationBooking.jsx) | Web | Kept after source review | Router reference; loading, errors, responsive layout |
| [TransportationBookingDetails](../client/src/pages/TransportationBookingDetails.jsx) | Web | Kept after source review | Router reference; loading, errors, responsive layout |
| [TransportationBookings](../client/src/pages/TransportationBookings.jsx) | Web | Kept after source review | Router reference; loading, errors, list/table, responsive layout |
| [TransportationPayment](../client/src/pages/TransportationPayment.jsx) | Web | Kept after source review | Router reference; loading, errors, responsive layout |
| [TransportationSuperAdminDashboard](../client/src/pages/admin/TransportationSuperAdminDashboard.jsx) | Web | Shared staff layout reviewed | Router reference; loading, errors, responsive layout |
| [AdminFumigationDashboardScreen](../RentalHubMobile/src/screens/admin/AdminFumigationDashboardScreen.js) | Android/iOS | Shared staff layout reviewed | Router reference; loading, errors |
| [AdminFumigationStateDashboardScreen](../RentalHubMobile/src/screens/admin/AdminFumigationStateDashboardScreen.js) | Android/iOS | Shared staff layout reviewed | Router reference; loading, errors |
| [AdminTransportationDashboardScreen](../RentalHubMobile/src/screens/admin/AdminTransportationDashboardScreen.js) | Android/iOS | Shared staff layout reviewed | Router reference; loading, errors |
| [AdminTransportationStateDashboardScreen](../RentalHubMobile/src/screens/admin/AdminTransportationStateDashboardScreen.js) | Android/iOS | Shared staff layout reviewed | Router reference; loading, errors |
| [FumigationCleaningBookingScreen](../RentalHubMobile/src/screens/fumigation/FumigationCleaningBookingScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors, responsive layout |
| [FumigationCleaningBookingDetailScreen](../RentalHubMobile/src/screens/fumigation/FumigationCleaningBookingDetailScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors |
| [FumigationCleaningBookingsScreen](../RentalHubMobile/src/screens/fumigation/FumigationCleaningBookingsScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors, responsive layout |
| [FumigationCleaningCatalogScreen](../RentalHubMobile/src/screens/fumigation/FumigationCleaningCatalogScreen.js) | Android/iOS | Kept after source review | Router reference; list/table, responsive layout |
| [FumigationCleaningPaymentScreen](../RentalHubMobile/src/screens/fumigation/FumigationCleaningPaymentScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors |
| [FumigationComplianceScreen](../RentalHubMobile/src/screens/service-admin/FumigationComplianceScreen.js) | Android/iOS | Shared staff layout reviewed | Router reference; loading, errors |
| [FumigationLiveTrackingScreen](../RentalHubMobile/src/screens/services/FumigationLiveTrackingScreen.js) | Android/iOS | Kept after source review | Router reference; simple or shared layout |
| [ServiceBookingsScreen](../RentalHubMobile/src/screens/service-admin/ServiceBookingsScreen.js) | Android/iOS | Shared staff layout reviewed | Router reference; loading, errors, responsive layout |
| [ServiceTrackingCentreScreen](../RentalHubMobile/src/screens/services/ServiceTrackingCentreScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors, responsive layout |
| [SuperAdminFumigationDashboardScreen](../RentalHubMobile/src/screens/admin/SuperAdminFumigationDashboardScreen.js) | Android/iOS | Shared staff layout reviewed | Router reference; loading, errors |
| [SuperAdminTransportationDashboardScreen](../RentalHubMobile/src/screens/admin/SuperAdminTransportationDashboardScreen.js) | Android/iOS | Shared staff layout reviewed | Router reference; loading, errors |
| [TransportWorkspaceScreen](../RentalHubMobile/src/screens/service-admin/TransportWorkspaceScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors, responsive layout |
| [TransportationBookingScreen](../RentalHubMobile/src/screens/transportation/TransportationBookingScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors, responsive layout |
| [TransportationBookingDetailScreen](../RentalHubMobile/src/screens/transportation/TransportationBookingDetailScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors |
| [TransportationBookingsScreen](../RentalHubMobile/src/screens/transportation/TransportationBookingsScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors, responsive layout |
| [TransportationLiveTrackingScreen](../RentalHubMobile/src/screens/services/TransportationLiveTrackingScreen.js) | Android/iOS | Kept after source review | Router reference; simple or shared layout |
| [TransportationPaymentScreen](../RentalHubMobile/src/screens/transportation/TransportationPaymentScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors |

## Careers, surveys and agents

| Screen | Platform | Result | Source checks |
| --- | --- | --- | --- |
| [Careers](../client/src/pages/Careers.jsx) | Web | Updated in redesign | Router reference; loading, errors, responsive layout |
| [AdminAgentManagement](../client/src/pages/admin/AdminAgentManagement.jsx) | Web | Kept after source review | Router reference; loading, errors, responsive layout |
| [MarketingAgentDashboard](../client/src/pages/marketing/MarketingAgentDashboard.jsx) | Web | Updated in redesign | Router reference; loading, errors, list/table, responsive layout |
| [PublicSurveyPage](../client/src/pages/PublicSurvey.jsx) | Web | Kept after source review | Router reference; loading, errors, responsive layout |
| [RecruitmentAdminDashboard](../client/src/pages/admin/RecruitmentAdminDashboard.jsx) | Web | Shared staff layout reviewed | Router reference; loading, errors, responsive layout |
| [CareersScreen](../RentalHubMobile/src/screens/shared/CareersScreen.js) | Android/iOS | Updated in redesign | Router reference; loading, errors, responsive layout |
| [AdminAgentAssignmentsScreen](../RentalHubMobile/src/screens/admin/AdminAgentAssignmentsScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors |
| [InterviewScreen](../RentalHubMobile/src/screens/shared/InterviewScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors, responsive layout |
| [MarketingAgentScreen](../RentalHubMobile/src/screens/shared/MarketingAgentScreen.js) | Android/iOS | Updated in redesign | Router reference; loading, errors, responsive layout |
| [PublicSurveyScreen](../RentalHubMobile/src/screens/shared/PublicSurveyScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors |
| [RecruitmentAdminScreen](../RentalHubMobile/src/screens/shared/RecruitmentAdminScreen.js) | Android/iOS | Shared staff layout reviewed | Router reference; loading, errors, responsive layout |
| [RecruitmentApplicationScreen](../RentalHubMobile/src/screens/shared/RecruitmentApplicationScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors |
| [SurveyScreen](../RentalHubMobile/src/screens/shared/SurveyScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors |
| [SurveyAnalyticsScreen](../RentalHubMobile/src/screens/shared/SurveyAnalyticsScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors |

## Administration, safety and service oversight

| Screen | Platform | Result | Source checks |
| --- | --- | --- | --- |
| [SuperAdminDashboard](../client/src/pages/SuperAdminDashboard.jsx) | Web | Updated in redesign | Router reference; loading, errors, responsive layout |
| [AdminCompliance](../client/src/pages/admin/AdminCompliance.jsx) | Web | Kept after source review | Router reference; loading, errors, responsive layout |
| [AdminConduct](../client/src/pages/admin/AdminConduct.jsx) | Web | Kept after source review | Router reference; loading, errors, responsive layout |
| [AdminDashboard](../client/src/pages/admin/AdminDashboard.jsx) | Web | Updated in redesign | Router reference; loading, errors, list/table, responsive layout |
| [AdminUserDetail](../client/src/pages/admin/AdminUserDetail.jsx) | Web | Kept after source review | Router reference; loading, errors, responsive layout |
| [AdminUsers](../client/src/pages/admin/AdminUsers.jsx) | Web | Kept after source review | Router reference; loading, errors, list/table, responsive layout |
| [AdminVerifications](../client/src/pages/admin/AdminVerifications.jsx) | Web | Kept after source review | Router reference; loading, errors |
| [BackgroundJobs](../client/src/pages/admin/BackgroundJobs.jsx) | Web | Kept after source review | Router reference; loading, errors, list/table, responsive layout |
| [StateAdminDashboard](../client/src/pages/admin/StateAdminDashboard.jsx) | Web | Shared staff layout reviewed | Router reference; loading, errors, list/table, responsive layout |
| [SuperAdminDashboardScreen](../RentalHubMobile/src/screens/admin/SuperAdminDashboardScreen.js) | Android/iOS | Updated in redesign | Router reference; loading, errors, list/table, responsive layout |
| [AdminAccountsScreen](../RentalHubMobile/src/screens/shared/AdminAccountsScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors, responsive layout |
| [AdminComplianceScreen](../RentalHubMobile/src/screens/admin/AdminComplianceScreen.js) | Android/iOS | Kept after source review | Router reference; errors |
| [AdminConductScreen](../RentalHubMobile/src/screens/shared/AdminConductScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors |
| [AdminDashboardScreen](../RentalHubMobile/src/screens/admin/AdminDashboardScreen.js) | Android/iOS | Shared staff layout reviewed | Router reference; loading, errors |
| [AdminMonitorScreen](../RentalHubMobile/src/screens/admin/AdminMonitorScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors |
| [AdminUserDetailScreen](../RentalHubMobile/src/screens/admin/AdminUserDetailScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors |
| [AdminUsersScreen](../RentalHubMobile/src/screens/admin/AdminUsersScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors |
| [AdminVerificationsScreen](../RentalHubMobile/src/screens/admin/AdminVerificationsScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors |
| [ContentModerationHub](../RentalHubMobile/src/screens/shared/ContentModerationHub.js) | Android/iOS | Kept after source review | Router reference; loading, errors |
| [DiasporaDeskScreen](../RentalHubMobile/src/screens/shared/DiasporaDeskScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors |
| [ModerationHubScreen](../RentalHubMobile/src/screens/shared/ModerationHubScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors |
| [StateAdminDashboardScreen](../RentalHubMobile/src/screens/state-admin/StateAdminDashboardScreen.js) | Android/iOS | Shared staff layout reviewed | Router reference; loading, errors |
| [StateAdminMigrationsScreen](../RentalHubMobile/src/screens/state-admin/StateAdminMigrationsScreen.js) | Android/iOS | Kept after source review | Router reference; errors |
| [StateMigrationScreen](../RentalHubMobile/src/screens/shared/StateMigrationScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors, responsive layout |
| [ZonalAdminScreen](../RentalHubMobile/src/screens/shared/ZonalAdminScreen.js) | Android/iOS | Shared staff layout reviewed | Router reference; loading, errors, responsive layout |
| [ZonalListScreen](../RentalHubMobile/src/screens/shared/ZonalListScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors |

## Marketing, search visibility and tour tools

| Screen | Platform | Result | Source checks |
| --- | --- | --- | --- |
| [SeoDashboard](../client/src/pages/SeoDashboard.jsx) | Web | Updated in redesign | Router reference; loading, errors, list/table, responsive layout |
| [TourAnalytics](../client/src/pages/admin/TourAnalytics.jsx) | Web | Updated in redesign | Router reference; loading, errors, list/table, responsive layout |
| [TourMusicLibrary](../client/src/pages/admin/TourMusicLibrary.jsx) | Web | Updated in redesign | Router reference; loading, errors, responsive layout |
| [EmailTemplateEditorScreen](../RentalHubMobile/src/screens/shared/EmailTemplateEditorScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors |
| [MarketingScreen](../RentalHubMobile/src/screens/shared/MarketingScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors, responsive layout |
| [MarketingBuilderScreen](../RentalHubMobile/src/screens/shared/MarketingBuilderScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors |
| [PlatformRatingsScreen](../RentalHubMobile/src/screens/shared/PlatformRatingsScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors, list/table, responsive layout |
| [SeoToolsScreen](../RentalHubMobile/src/screens/shared/SeoToolsScreen.js) | Android/iOS | Updated in redesign | Router reference; loading, errors |
| [SuperAdminSeoDashboardScreen](../RentalHubMobile/src/screens/admin/SuperAdminSeoDashboardScreen.js) | Android/iOS | Kept after source review | Router reference; simple or shared layout |
| [TourAnalyticsScreen](../RentalHubMobile/src/screens/shared/TourAnalyticsScreen.js) | Android/iOS | Updated in redesign | Router reference; loading, errors, responsive layout |
| [WhatsappMarketingScreen](../RentalHubMobile/src/screens/shared/WhatsappMarketingScreen.js) | Android/iOS | Kept after source review | Router reference; loading, errors, responsive layout |
