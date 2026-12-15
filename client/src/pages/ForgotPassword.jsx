import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../services/api';
import { toast } from 'react-toastify';
import TurnstileWidget from '../components/common/TurnstileWidget';

const ForgotPassword = () => {
  const { t } = useTranslation();
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState(null);
  const turnstileRef = useRef(null);

  const submit = async (e) => {
    e.preventDefault();
    if (loading) return;

    if (!turnstileToken && process.env.REACT_APP_TURNSTILE_SITE_KEY)
      return toast.error('Please complete the security check.');

    setLoading(true);
    try {
      await api.post('/auth/forgot-password', { email, turnstile_token: turnstileToken });
      toast.success(t('forgot_password.toast.success'));
    } catch {
      toast.error(t('forgot_password.toast.error'));
      setTurnstileToken(null);
      turnstileRef.current?.reset();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="account-flow min-h-screen flex items-center justify-center">
      <form onSubmit={submit} className="account-form-card card max-w-md w-full">
        <h1 className="text-xl font-bold mb-4">{t('forgot_password.title')}</h1>
        <input
          className="input mb-4"
          placeholder={t('forgot_password.email_placeholder')}
          value={email}
          onChange={e => setEmail(e.target.value)}
        />
        <button className="btn btn-primary w-full" disabled={loading}>{loading ? t('forgot_password.sending') : t('forgot_password.send_reset_link')}</button>

        <div className="flex justify-center mt-3">
          <TurnstileWidget
            ref={turnstileRef}
            action="rentalhub_forgot_password"
            onToken={setTurnstileToken}
            onExpire={() => setTurnstileToken(null)}
            onError={() => setTurnstileToken(null)}
          />
        </div>
      </form>
    </div>
  );
};

export default ForgotPassword;
