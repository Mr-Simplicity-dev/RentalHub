const jwt = require('jsonwebtoken');
const { getFrontendUrl } = require('../config/utils/frontendUrl');
const { sendPasswordResetEmail } = require('../config/utils/emailService');

async function sendPasswordRecovery(user, { securityNotice = false, verifyEmail = false } = {}) {
  const secret = process.env.JWT_SECRET;
  const frontendUrl = getFrontendUrl();
  const resetToken = jwt.sign(
    { userId: user.id, purpose: 'password-reset', tv: Number(user.token_version || 1) },
    secret,
    { algorithm: 'HS256', expiresIn: '1h' }
  );
  let verificationUrl;
  if (verifyEmail) {
    const verificationToken = jwt.sign(
      { userId: user.id, email: user.email, purpose: 'email-verification' },
      secret,
      { algorithm: 'HS256', expiresIn: '24h' }
    );
    verificationUrl = `${frontendUrl}/verify-email?token=${encodeURIComponent(verificationToken)}`;
  }
  return sendPasswordResetEmail(user.email, `${frontendUrl}/reset-password/${resetToken}`, {
    securityNotice, verificationUrl,
  });
}

module.exports = { sendPasswordRecovery };
