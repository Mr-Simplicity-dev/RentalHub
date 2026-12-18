const logger = require('./logger');
const mailer = require('./mailer');
const { getFrontendUrl } = require('./frontendUrl');
const { esc, RECEIPT_NOTICE } = require('./receiptFormat');

const FRONTEND_URL = getFrontendUrl();

// Late-bound so tests can intercept outgoing mail by patching mailer.sendEmail.
const sendEmail = (payload) => mailer.sendEmail(payload);

// Send verification email
exports.sendVerificationEmail = async (email, verificationToken) => {
  const verificationUrl = `${FRONTEND_URL}/verify-email?token=${verificationToken}`;

  try {
    const delivery = await sendEmail({
      to: email,
      subject: 'Verify your email | Amana RentalHub NG',
      html: `
        <div style="font-family: sans-serif; line-height: 1.6;">
          <h2>Email Verification</h2>
          <p>Please click the button below to verify your email address:</p>
          <p>
            <a href="${verificationUrl}" style="background:#0284c7;color:#fff;padding:12px 18px;border-radius:6px;text-decoration:none;">
              Verify Email
            </a>
          </p>
          <p>This link will expire in 24 hours.</p>
        </div>
      `,
    });
    if (delivery?.success !== true || (delivery.simulated && process.env.NODE_ENV === 'production')) throw new Error('Verification email was not accepted by the email provider');
    return { success: true };
  } catch (error) {
    logger.error('Email send error:', error);
    return { success: false, error: error.message };
  }
};

// Send payment receipt email
exports.sendPaymentReceiptEmail = async ({
  email,
  fullName,
  receiptNumber,
  reference,
  date,
  items,
  total,
  status,
  method,
  channel,
  documentType,
  methodLine,
  currency = 'NGN',
  rent = null,
  quoteUsd,
  fxRate,
  fxMarkupPct,
  quoteCurrency,
}) => {
  try {
    const rowsHtml = (items || [])
      .map(
        (item) => `
      <tr>
        <td style="padding:8px 12px;border-bottom:1px solid #eee;">${esc(item.label)}</td>
        <td style="padding:8px 12px;border-bottom:1px solid #eee;text-align:right;">${esc(item.amount)}</td>
      </tr>`
      )
      .join('');

    // Detailed rent context - every line renders only when the value exists.
    const rentLines = [
      ['Payment For', rent?.paymentFor],
      ['Property', rent?.propertyTitle],
      ['Property Address', rent?.propertyAddress],
      ['Tenant', rent?.tenantName],
      ['Landlord', rent?.landlordName],
      [
        'Rental Period',
        rent?.rentalPeriod
          ? rent.rentalPeriod.end
            ? `${rent.rentalPeriod.start} - ${rent.rentalPeriod.end}`
            : rent.rentalPeriod.start
          : null,
      ],
    ]
      .filter(([, value]) => value)
      .map(
        ([label, value]) => `
      <p style="margin:4px 0;"><strong>${esc(label)}:</strong> ${esc(value)}</p>`
      )
      .join('');

    const platformFeeHtml =
      Number(rent?.platformFee) > 0
        ? `
      <div style="margin-top:12px;padding:10px 12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;font-size:13px;color:#475569;">
        <p style="margin:0;"><strong>Platform/Service Fee:</strong> ₦${Number(rent.platformFee).toLocaleString()} (deducted from the landlord's payout - not charged to you)</p>
      </div>`
        : '';

    const quoteHtml =
      Number(quoteUsd) > 0
        ? `
      <div style="margin-top:12px;padding:10px 12px;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;font-size:13px;color:#166534;">
        <p style="margin:0 0 4px;"><strong>Diaspora registration quote</strong></p>
        <p style="margin:2px 0;">Quote: <strong>$${Number(quoteUsd).toFixed(2)} USD</strong>${quoteCurrency ? ` (${esc(quoteCurrency)})` : ''}</p>
        ${fxRate ? `<p style="margin:2px 0;">FX rate applied: ₦${Number(fxRate).toLocaleString()} / USD</p>` : ''}
        ${fxMarkupPct ? `<p style="margin:2px 0;">FX markup: ${Number(fxMarkupPct).toFixed(2)}%</p>` : ''}
        <p style="margin:2px 0;">Amount charged: ${esc(total)} NGN</p>
      </div>`
        : '';

    const methodLineHtml =
      methodLine || (channel ? `${method || 'Paystack'} — ${channel}` : (method || 'Paystack'));

    await sendEmail({
      to: email,
      subject: `Payment Receipt ${receiptNumber} - Amana RentalHub NG`,
      html: `
        <div style="font-family: Arial, Helvetica, sans-serif; line-height: 1.6; max-width: 560px; margin: 0 auto; color:#334155;">
          <div style="text-align:center; padding-bottom:16px; border-bottom:2px solid #0284c7;">
            <div style="font-family:'Segoe Script','Brush Script MT',cursive; font-size:26px; color:#6e1b2b;">Amana</div>
            <h2 style="margin:0 0 2px; color:#0f172a;">Amana RentalHub NG</h2>
            <p style="margin:0; color:#64748b; font-size:12px;">rentalhub.com.ng &nbsp;•&nbsp; support@rentalhub.com.ng</p>
            <p style="margin:10px 0 0; color:#64748b;">${esc(documentType || 'OFFICIAL PAYMENT RECEIPT')}</p>
            <p style="margin:6px 0 0; font-weight:600; color:#0f172a;">${esc(receiptNumber)}</p>
          </div>
          <div style="padding:16px 0; font-size:14px;">
            <p style="margin:4px 0;"><strong>Paid by:</strong> ${esc(fullName || email)}</p>
            <p style="margin:4px 0;"><strong>Email:</strong> ${esc(email)}</p>
            <p style="margin:4px 0;"><strong>Date:</strong> ${esc(date)}</p>
            <p style="margin:4px 0;"><strong>Reference:</strong> ${esc(reference)}</p>
            <p style="margin:4px 0;"><strong>Status:</strong> ${esc(status)}</p>
            <p style="margin:4px 0;"><strong>Payment method:</strong> ${esc(methodLineHtml)}</p>
            <p style="margin:4px 0;"><strong>Currency:</strong> ${esc(currency)}</p>
          </div>
          ${rentLines ? `<div style="padding:0 0 8px; font-size:14px;">${rentLines}</div>` : ''}
          <table style="width:100%; border-collapse:collapse; font-size:14px;">
            <thead>
              <tr style="background:#f8fafc;">
                <th style="padding:8px 12px; text-align:left;">Description</th>
                <th style="padding:8px 12px; text-align:right;">Amount</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
            </tbody>
            <tfoot>
              <tr>
                <td style="padding:10px 12px; font-weight:700; border-top:2px solid #e2e8f0;">Total Paid</td>
                <td style="padding:10px 12px; text-align:right; font-weight:700; color:#0284c7; border-top:2px solid #e2e8f0;">${esc(total)}</td>
              </tr>
            </tfoot>
          </table>
          ${platformFeeHtml}
          ${quoteHtml}
          <p style="padding-top:16px; font-size:12px; color:#94a3b8; text-align:center;">
            Thank you for using Amana RentalHub NG. You can view and print this receipt from your Payment History.
          </p>
          <p style="font-size:10px; color:#cbd5e1; text-align:center; margin-top:4px;">
            ${esc(RECEIPT_NOTICE)}
          </p>
        </div>
      `,
    });
    return { success: true };
  } catch (error) {
    logger.error('Payment receipt email error:', error);
    return { success: false, error: error.message };
  }
};

// Send "complete your registration" email (failed payment or reminder)
exports.sendCompleteRegistrationEmail = async ({
  email,
  fullName,
  reference,
  subject = 'Complete Your Amana RentalHub NG Registration',
  message = 'Your registration payment did not complete. Please finish your payment to activate your account.',
}) => {
  const resumeUrl = `${FRONTEND_URL}/register?registration_ref=${encodeURIComponent(reference)}`;
  if (!process.env.RESEND_API_KEY) {
    logger.info?.('Simulated complete registration email (RESEND_API_KEY not configured)', { email, reference });
    return { success: true, simulated: true };
  }
  try {
    await sendEmail({
      to: email,
      subject,
      html: `
        <div style="font-family: sans-serif; line-height: 1.6; max-width: 560px; margin: 0 auto;">
          <div style="text-align:center; padding-bottom:16px; border-bottom:2px solid #0284c7;">
            <h2 style="margin:0; color:#0f172a;">Amana RentalHub NG</h2>
            <p style="margin:4px 0 0; color:#64748b;">${esc(subject)}</p>
          </div>
          <div style="padding:16px 0; font-size:14px; color:#334155;">
            <p>Hello ${esc(fullName || email)},</p>
            <p>${esc(message)}</p>
            <p style="margin:4px 0;"><strong>Reference:</strong> ${esc(reference)}</p>
            <p>
              <a href="${resumeUrl}" style="display:inline-block; background:#0284c7; color:#fff; padding:12px 18px; border-radius:6px; text-decoration:none; margin-top:8px;">
                Resume Registration &amp; Pay
              </a>
            </p>
            <p style="font-size:12px; color:#94a3b8; margin-top:12px;">
              Your details have been saved securely. You can resume exactly where you stopped with the link above.
            </p>
          </div>
        </div>
      `,
    });
    return { success: true };
  } catch (error) {
    logger.error('Complete registration email error:', error);
    return { success: false, error: error.message };
  }
};

// Send rent savings contribution receipt
exports.sendSavingsReceiptEmail = async ({
  email,
  fullName,
  amount,
  fee,
  net,
  month,
  planId,
  reference,
}) => {
  try {
    await sendEmail({
      to: email,
      subject: `Rent Savings Receipt — ${month}`,
      html: `
        <div style="font-family: sans-serif; line-height: 1.6; max-width: 560px; margin: 0 auto;">
          <div style="text-align:center; padding-bottom:16px; border-bottom:2px solid #059669;">
            <h2 style="margin:0; color:#0f172a;">Amana RentalHub NG</h2>
            <p style="margin:4px 0 0; color:#64748b;">Rent Savings Contribution Receipt</p>
          </div>
          <div style="padding:16px 0; font-size:14px; color:#334155;">
            <p>Hello ${esc(fullName || email)},</p>
            <p>Your rent savings contribution for <strong>${esc(month)}</strong> was received.</p>
            <table style="width:100%; border-collapse:collapse; margin-top:8px; font-size:13px;">
              <tr>
                <td style="padding:6px 0; color:#64748b;">Contribution</td>
                <td style="padding:6px 0; text-align:right; font-weight:600;">₦${Number(amount || 0).toLocaleString()}</td>
              </tr>
              <tr>
                <td style="padding:6px 0; color:#64748b;">Platform fee (1%)</td>
                <td style="padding:6px 0; text-align:right;">₦${Number(fee || 0).toLocaleString()}</td>
              </tr>
              <tr style="border-top:1px solid #e2e8f0;">
                <td style="padding:6px 0; font-weight:700;">Net saved</td>
                <td style="padding:6px 0; text-align:right; font-weight:700; color:#059669;">₦${Number(net || 0).toLocaleString()}</td>
              </tr>
            </table>
            <p style="font-size:12px; color:#94a3b8; margin-top:8px;">
              Plan #${esc(String(planId))} · Reference: ${esc(reference || '')}
            </p>
          </div>
        </div>
      `,
    });
    return { success: true };
  } catch (error) {
    logger.error('Savings receipt email error:', error);
    return { success: false, error: error.message };
  }
};

// Send welcome email
exports.sendWelcomeEmail = async (email, fullName, userType) => {
  try {
    await sendEmail({
      to: email,
      subject: 'Welcome to Amana RentalHub NG',
      html: `
        <div style="font-family: sans-serif; line-height: 1.6;">
          <h2>Welcome ${esc(fullName)}!</h2>
          <p>Your ${userType} account has been successfully created.</p>
          <p>Please complete your identity verification by uploading your NIN and passport photo.</p>
        </div>
      `,
    });
  } catch (error) {
    logger.error('Welcome email error:', error);
  }
};

exports.sendLawyerInviteEmail = async ({
  email,
  clientName,
  clientRole,
  inviteUrl,
  expiresInHours = 72,
}) => {
  try {
    await sendEmail({
      to: email,
      subject: 'Lawyer Invitation - Amana RentalHub NG',
      html: `
        <div style="font-family: sans-serif; line-height: 1.6;">
          <h2>You have been invited as a lawyer</h2>
          <p><strong>${clientName}</strong> (${clientRole}) invited you to represent them at Amana RentalHub NG, A Platform that connects landlords to tenants on property renting.</p>
          <p>
            <a href="${inviteUrl}" style="background:#0284c7;color:#fff;padding:12px 18px;border-radius:6px;text-decoration:none;">
              Set Password & Activate Lawyer Access
            </a>
          </p>
          <p>This link expires in ${expiresInHours} hours.</p>
        </div>
      `,
    });
    return { success: true };
  } catch (error) {
    logger.error('Lawyer invite email error:', error);
    return { success: false, error: error.message };
  }
};

exports.sendPlatformLawyerInviteEmail = async ({
  email,
  inviteUrl,
  expiresInHours = 72,
  assignedByName = 'Amana RentalHub NG',
}) => {
  try {
    await sendEmail({
      to: email,
      subject: 'Amana RentalHub NG Lawyer Invitation',
      html: `
        <div style="font-family: sans-serif; line-height: 1.6;">
          <h2>You have been selected to serve as a Amana RentalHub NG lawyer</h2>
          <p><strong>${assignedByName}</strong> added you to the Amana RentalHub NG lawyer program.</p>
          <p>Use the button below to create your password, activate your lawyer account, and complete your profile.</p>
          <p>
            <a href="${inviteUrl}" style="background:#0284c7;color:#fff;padding:12px 18px;border-radius:6px;text-decoration:none;">
              Create Password & Activate Lawyer Account
            </a>
          </p>
          <p>This link expires in ${expiresInHours} hours.</p>
        </div>
      `,
    });
    return { success: true };
  } catch (error) {
    logger.error('Platform lawyer invite email error:', error);
    return { success: false, error: error.message };
  }
};

exports.sendAgentInviteEmail = async ({
  email,
  landlordName,
  agentName,
  inviteUrl,
  expiresInHours = 72,
}) => {
  try {
    await sendEmail({
      to: email,
      subject: 'Amana RentalHub NG Agent Invitation',
      html: `
        <div style="font-family: sans-serif; line-height: 1.6;">
          <h2>You have been invited to help manage a landlord account</h2>
          <p><strong>${landlordName}</strong> invited you to serve as their agent on Amana RentalHub NG.</p>
          <p>${agentName ? `${agentName}, use the button below to create your password and activate your agent access.` : 'Use the button below to create your password and activate your agent access.'}</p>
          <p>
            <a href="${inviteUrl}" style="background:#0284c7;color:#fff;padding:12px 18px;border-radius:6px;text-decoration:none;">
              Create Password & Activate Agent Access
            </a>
          </p>
          <p>This link expires in ${expiresInHours} hours.</p>
        </div>
      `,
    });
    return { success: true };
  } catch (error) {
    logger.error('Agent invite email error:', error);
    return { success: false, error: error.message };
  }
};

exports.sendAgentAssignmentNoticeEmail = async ({
  email,
  landlordName,
  inviterName,
  dashboardUrl,
}) => {
  try {
    await sendEmail({
      to: email,
      subject: 'Amana RentalHub NG Agent Assignment Updated',
      html: `
        <div style="font-family: sans-serif; line-height: 1.6;">
          <h2>Your agent assignment is active</h2>
          <p><strong>${inviterName || landlordName}</strong> assigned you to support <strong>${landlordName}</strong> on Amana RentalHub NG.</p>
          <p>You can now sign in and start helping with approved landlord operations.</p>
          <p>
            <a href="${dashboardUrl}" style="background:#0284c7;color:#fff;padding:12px 18px;border-radius:6px;text-decoration:none;">
              Open Agent Dashboard
            </a>
          </p>
        </div>
      `,
    });
    return { success: true };
  } catch (error) {
    logger.error('Agent assignment notice email error:', error);
    return { success: false, error: error.message };
  }
};

// Send password reset email
exports.sendPasswordResetEmail = async (email, resetUrl, { securityNotice = false, verificationUrl } = {}) => {
  try {
    const delivery = await sendEmail({
      to: email,
      subject: securityNotice ? 'Choose a new password | Amana RentalHub NG' : 'Reset your password | Amana RentalHub NG',
      html: `
        <h1 style="margin:0 0 14px;font:700 25px/1.3 Arial,Helvetica,sans-serif;color:#0a1b36;">Choose a new password</h1>
        <p style="margin:0 0 20px;">${securityNotice
          ? 'We reset your password and ended your previous sign-ins after a security review. Choose a new password to use Amana RentalHub NG again.'
          : 'We received a request to reset the password for your Amana RentalHub NG account.'}</p>
        ${verificationUrl ? `
          <p style="margin:0 0 12px;"><strong>1. Verify your new sign-in email</strong><br>
            <a href="${esc(verificationUrl)}" style="color:#155799;font-weight:700;">Verify email address</a></p>
          <p style="margin:0 0 10px;"><strong>2. Choose a new password</strong></p>
        ` : ''}
        <p style="margin:0 0 20px;"><a href="${esc(resetUrl)}" style="display:inline-block;background:#0c4585;color:#fff;padding:12px 20px;border-radius:7px;text-decoration:none;font-weight:700;">Choose a new password</a></p>
        <p style="margin:0;color:#43556d;font-size:14px;">The password link lasts one hour. If it expires, choose Forgot password on the Amana RentalHub NG sign-in page.</p>
      `,
    });
    if (delivery?.success !== true || (delivery.simulated && process.env.NODE_ENV === 'production')) {
      return { success: false };
    }
    return { success: true, id: delivery.id || null };
  } catch {
    logger.error('Password reset email delivery failed');
    return { success: false };
  }
};

// Send application notification to landlord
exports.sendApplicationNotification = async (
  landlordEmail,
  landlordName,
  tenantName,
  propertyTitle,
  applicationId
) => {
  try {
    await sendEmail({
      to: landlordEmail,
      subject: 'New Property Application Received',
      html: `
        <div style="font-family: sans-serif; line-height: 1.6;">
          <h2>New Application Received</h2>
          <p>Hello ${landlordName},</p>
          <p><strong>${tenantName}</strong> has submitted an application for your property:</p>
          <p><strong>${propertyTitle}</strong></p>
          <p>Please log in to your dashboard to review the application.</p>
          <a href="${FRONTEND_URL}/landlord/applications/${applicationId}">
            View Application
          </a>
        </div>
      `,
    });
  } catch (error) {
    logger.error('Application notification email error:', error);
  }
};

// Send application status update to tenant
exports.sendApplicationStatusUpdate = async (
  tenantEmail,
  tenantName,
  propertyTitle,
  status,
  reason = ''
) => {
  const statusMessage =
    status === 'approved'
      ? 'Your application has been <strong>approved</strong>! The landlord will contact you soon.'
      : `Your application has been <strong>rejected</strong>. ${
          reason ? `Reason: ${reason}` : ''
        }`;

  try {
    await sendEmail({
      to: tenantEmail,
      subject: `Application ${status.charAt(0).toUpperCase() + status.slice(1)} - ${propertyTitle}`,
      html: `
        <div style="font-family: sans-serif; line-height: 1.6;">
          <h2>Application Status Update</h2>
          <p>Hello ${tenantName},</p>
          <p>${statusMessage}</p>
          <p><strong>Property:</strong> ${propertyTitle}</p>
          <p>Log in to view more details.</p>
          <a href="${FRONTEND_URL}/applications">View My Applications</a>
        </div>
      `,
    });
  } catch (error) {
    logger.error('Application status email error:', error);
  }
};

// Send message notification
exports.sendMessageNotification = async (
  receiverEmail,
  receiverName,
  senderName,
  messageText
) => {
  const truncatedMessage =
    messageText.length > 100 ? messageText.substring(0, 100) + '...' : messageText;

  try {
    await sendEmail({
      to: receiverEmail,
      subject: `New Message from ${senderName}`,
      html: `
        <div style="font-family: sans-serif; line-height: 1.6;">
          <h2>New Message</h2>
          <p>Hello ${esc(receiverName)},</p>
          <p>You have received a new message from <strong>${esc(senderName)}</strong>:</p>
          <blockquote style="background: #f5f5f5; padding: 15px; border-left: 4px solid #0284c7;">
            ${esc(truncatedMessage)}
          </blockquote>
          <p>Log in to read and reply to the message.</p>
          <a href="${FRONTEND_URL}/messages">View Messages</a>
        </div>
      `,
    });
  } catch (error) {
    logger.error('Message notification email error:', error);
  }
};

// Send fraud alert to super admin
exports.sendFraudAlertEmail = async ({
  adminEmail,
  adminName,
  lawyerName,
  lawyerEmail,
  matchedUserName,
  matchedUserType,
  matchedUserEmail,
  alertTime,
}) => {
  try {
    await sendEmail({
      to: adminEmail,
      subject: 'URGENT: Fraud Alert - Duplicate Passport Detected',
      html: `
        <div style="font-family: sans-serif; line-height: 1.6; color: #333;">
          <div style="background: #fee; border: 2px solid #c33; padding: 15px; border-radius: 6px; margin-bottom: 20px;">
            <h2 style="color: #c33; margin-top: 0;">🚨 FRAUD ALERT 🚨</h2>
            <p style="margin: 0;"><strong>Duplicate passport detected during lawyer verification</strong></p>
          </div>

          <h3>Alert Details:</h3>
          <table style="width: 100%; border-collapse: collapse; margin-bottom: 20px;">
            <tr style="background: #f9f9f9;">
              <td style="padding: 8px; border: 1px solid #ddd;"><strong>Time:</strong></td>
              <td style="padding: 8px; border: 1px solid #ddd;">${esc(alertTime)}</td>
            </tr>
            <tr>
              <td style="padding: 8px; border: 1px solid #ddd;"><strong>Alert Type:</strong></td>
              <td style="padding: 8px; border: 1px solid #ddd;">Duplicate Identity - Passport Match</td>
            </tr>
          </table>

          <h3>Lawyer Account (Attempting to Register):</h3>
          <ul style="background: #f0f8ff; padding: 15px; border-left: 4px solid #0284c7; border-radius: 4px;">
            <li><strong>Name:</strong> ${esc(lawyerName)}</li>
            <li><strong>Email:</strong> ${esc(lawyerEmail)}</li>
            <li><strong>Status:</strong> Flagged for fraud verification</li>
          </ul>

          <h3>Matched Account (Existing User):</h3>
          <ul style="background: #f0f0f0; padding: 15px; border-left: 4px solid #999; border-radius: 4px;">
            <li><strong>Name:</strong> ${esc(matchedUserName)}</li>
            <li><strong>Email:</strong> ${esc(matchedUserEmail)}</li>
            <li><strong>User Type:</strong> ${esc(matchedUserType)}</li>
            <li><strong>Issue:</strong> Same passport photo used in multiple accounts</li>
          </ul>

          <h3>Recommended Actions:</h3>
          <ol>
            <li>Investigate the lawyer account: ${esc(lawyerEmail)}</li>
            <li>Compare both passport photos in admin panel</li>
            <li>Contact lawyer for explanation</li>
            <li>Contact original ${esc(matchedUserType)}: ${esc(matchedUserEmail)}</li>
            <li>Suspend lawyer account if fraud confirmed</li>
            <li>Mark alert as resolved/false-positive when investigation complete</li>
          </ol>

          <p style="margin-top: 30px; font-size: 12px; color: #999;">
            This is an automated fraud detection alert. Please investigate immediately.
          </p>
        </div>
      `,
    });
    return { success: true };
  } catch (error) {
    logger.error('Fraud alert email error:', error);
    return { success: false, error: error.message };
  }
};
