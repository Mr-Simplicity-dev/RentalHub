import React, { useRef, useState } from 'react';
import { isPasswordWithinByteLimit, passwordLengthMessage, passwordPattern } from '../utils/newPasswordPolicy';
import { useTranslation } from 'react-i18next';
import { useParams, useNavigate } from 'react-router-dom';
import api from '../services/api';
import { toast } from 'react-toastify';
import TurnstileWidget from '../components/common/TurnstileWidget';
import { FaEye, FaEyeSlash } from 'react-icons/fa';

const ResetPassword = () => {
  const { t } = useTranslation();
  const { token } = useParams();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState(null);
  const turnstileRef = useRef(null);

  const submit = async (e) => {
    e.preventDefault();
    if (loading) return;
    if (!isPasswordWithinByteLimit(password)) {
      return toast.error(t('registrationDraft.password_length_bytes', { defaultValue: passwordLengthMessage }));
    }
    if (!passwordPattern.test(password)) return toast.error(t('registrationDraft.password_rule'));

    if (!turnstileToken && process.env.REACT_APP_TURNSTILE_SITE_KEY)
      return toast.error('Please complete the security check.', { importance: 'important' });

    setLoading(true);
    try {
      await api.post(`/auth/reset-password/${token}`, { password, turnstile_token: turnstileToken });
      toast.success(t('reset_password.toast.success'));
      navigate('/login');
    } catch {
      toast.error(t('reset_password.toast.error'));
      setTurnstileToken(null);
      turnstileRef.current?.reset();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="account-flow min-h-screen flex items-center justify-center">
      <form onSubmit={submit} className="account-form-card card max-w-md w-full">
        <h1 className="text-xl font-bold mb-4">{t('reset_password.title')}</h1>
        <div className="relative mb-4">
          <input
            type={showPassword ? 'text' : 'password'}
            autoComplete="new-password"
            required
            className="input w-full pr-11"
            placeholder={t('reset_password.new_password_placeholder')}
            value={password}
            onChange={e => setPassword(e.target.value)}
          />
          <button
            type="button"
            onClick={() => setShowPassword(prev => !prev)}
            aria-label={showPassword ? 'Hide new password' : 'Show new password'}
            aria-pressed={showPassword}
            className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 transition hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 dark:text-slate-400 dark:hover:text-slate-200"
          >
            {showPassword ? <FaEyeSlash aria-hidden="true" /> : <FaEye aria-hidden="true" />}
          </button>
        </div>
        <button className="btn btn-primary w-full" disabled={loading}>{loading ? t('reset_password.resetting') : t('reset_password.reset_button')}</button>

        <div className="flex justify-center mt-3">
          <TurnstileWidget
            ref={turnstileRef}
            action="rentalhub_reset_password"
            onToken={setTurnstileToken}
            onExpire={() => setTurnstileToken(null)}
            onError={() => setTurnstileToken(null)}
          />
        </div>
      </form>
    </div>
  );
};

export default ResetPassword;
