const logger = require('./logger');
const { Resend } = require('resend');
const { BRAND_NAME, renderBrandedEmail, emailPlainText } = require('./emailBranding');
const { esc: escapeText } = require('./receiptFormat');

const REPLY_TO = process.env.EMAIL_REPLY_TO || undefined;
const EMAIL_TIMEOUT_MS = Number(process.env.EMAIL_TIMEOUT_MS || 12000);
const resend = process.env.RESEND_API_KEY
  ? new Resend(process.env.RESEND_API_KEY)
  : null;

const extractEmailAddress = (value) => {
  if (!value) return '';

  const input = String(value).trim();
  const match = input.match(/<([^>]+)>/);

  return (match ? match[1] : input).trim().toLowerCase();
};

const FROM = `${BRAND_NAME} <${extractEmailAddress(process.env.EMAIL_FROM || 'support@rentalhub.com.ng')}>`;

// Validate EMAIL_FROM domain at startup
const validateSenderDomain = () => {
  const email = extractEmailAddress(FROM);
  if (!email || !email.includes('@')) {
    logger.error('MAILER WARNING: EMAIL_FROM does not contain a valid email address. Sending will likely fail.');
    return;
  }
  const domain = email.split('@')[1].toLowerCase();
  const knownVerifiedDomains = ['rentalhub.com.ng'];
  if (!knownVerifiedDomains.includes(domain)) {
    logger.warn(`MAILER WARNING: EMAIL_FROM domain "${domain}" is not in the known verified list. Ensure it is verified with Resend before sending.`);
  }
};
validateSenderDomain();

const formatProviderError = (providerError) => {
  if (!providerError) {
    return 'Email delivery failed';
  }

  if (typeof providerError === 'string') {
    return providerError;
  }

  const message =
    providerError.message ||
    providerError.name ||
    'Email delivery failed';
  const code =
    providerError.statusCode ||
    providerError.status ||
    providerError.code;

  return code ? `${message} (code: ${code})` : message;
};

const getSenderHint = () => {
  if (extractEmailAddress(FROM) !== 'support@rentalhub.com.ng') {
    return '';
  }

  return 'The configured sender was rejected by the email provider. Confirm that EMAIL_FROM uses a verified sender on your Resend domain.';
};

const sendWithTimeout = async payload => {
  let timer;
  try {
    return await Promise.race([
      resend.emails.send(payload),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Email send timeout')), EMAIL_TIMEOUT_MS);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
};

exports.sendEmail = async ({ to, subject, html, text, attachments, unsubscribeUrl, unsubscribeOneClickUrl }) => {
  if(!to || (Array.isArray(to)&&to.length===0))return {success:false,skipped:true,reason:'missing_recipient'};
  const recipients=Array.isArray(to)?to:[to];
  if(recipients.some(value=>!require('validator').isEmail(extractEmailAddress(value))))throw new Error('A valid recipient email is required');

  if (!resend) {
    if (process.env.NODE_ENV === 'production') throw new Error('Email delivery is not configured.');
    logger.info('Simulated email delivery (RESEND_API_KEY not configured)', {
      to: Array.isArray(to) ? to.join(', ') : to,
      subject,
    });
    return { success: true, simulated: true, id: `simulated-${Date.now()}` };
  }

  const textHtml = text ? '<p>' + escapeText(text).replace(/\r?\n/g, '<br>') + '</p>' : '';
  const primaryPayload = {
    from: FROM,
    to,
    subject,
    html: renderBrandedEmail(html || textHtml, { title: subject, unsubscribeUrl }),
    text: emailPlainText(textHtml || html, { unsubscribeUrl }),
    ...(unsubscribeOneClickUrl ? {
      headers: {
        'List-Unsubscribe': '<' + unsubscribeOneClickUrl + '>',
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      },
    } : {}),
    ...(attachments ? { attachments } : {}),
    ...(REPLY_TO ? { replyTo: REPLY_TO } : {}),
  };

  const result = await sendWithTimeout(primaryPayload);

  if (!result) {
    throw new Error('Email provider returned an empty response');
  }

  if (result.error) {
    const errorMessage = [formatProviderError(result.error), getSenderHint()]
      .filter(Boolean)
      .join(' ');

    throw new Error(errorMessage);
  }

  return { success: true, id: result?.data?.id || null };
};

