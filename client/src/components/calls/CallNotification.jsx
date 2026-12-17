import React from 'react';
import { createPortal } from 'react-dom';
import { FaPhone, FaPhoneSlash, FaTimes } from 'react-icons/fa';
import { useTranslation } from 'react-i18next';
import './callWindow.css';

const CallNotification = ({
  soundBlocked,
  onEnableSound,
  incomingCall,
  outgoingCall,
  activeCallNotice,
  onAccept,
  onReject,
  onEnd,
}) => {
  const { t } = useTranslation();

  const callLabel = (call) => {
    if (!call) return t('call_notification.call', 'Call');
    if (call.callType === 'virtual_tour') return t('call_notification.virtual_tour_request', 'Virtual tour request');
    if (call.callType === 'video') return t('call_notification.video_call', 'Video call');
    return t('call_notification.audio_call', 'Audio call');
  };

  const call = incomingCall || outgoingCall || activeCallNotice;

  if (!call || typeof document === 'undefined') return null;

  const isIncoming = Boolean(incomingCall);
  const isOutgoing = Boolean(outgoingCall);
  const isAcceptedNotice = Boolean(activeCallNotice);
  const title = isIncoming
    ? t('call_notification.incoming', 'Incoming {{label}}', {
        label: callLabel(call).toLowerCase(),
      })
    : isAcceptedNotice
      ? t('call_notification.accepted', '{{label}} accepted', { label: callLabel(call) })
      : call.callType === 'virtual_tour'
        ? t('call_notification.requesting_virtual_tour', 'Requesting virtual tour from {{name}}', {
            name: call.receiver?.full_name || t('call_notification.receiver', 'receiver'),
          })
        : t('call_notification.calling', 'Calling {{name}}', {
            name: call.receiver?.full_name || t('call_notification.receiver', 'receiver'),
          });

  const overlay = isIncoming ? (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="w-full max-w-sm rounded-3xl bg-white p-6 text-center shadow-2xl">
        <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-emerald-100 text-3xl text-emerald-700 animate-pulse"><FaPhone /></div>
        <p className="mt-4 text-sm font-semibold uppercase tracking-wide text-emerald-700">{title}</p>
        <h2 className="mt-1 break-words text-2xl font-bold text-gray-900">{call.caller?.full_name || t('call_notification.a_user', 'A user')}</h2>
        {call.propertyTitle && <p className="mt-2 text-sm text-gray-600">{call.propertyTitle}</p>}
        {soundBlocked && <button type="button" onClick={onEnableSound} className="mt-4 rounded-lg border px-3 py-2 text-sm">Enable call sounds</button>}
        <div className="mt-6 flex justify-center gap-4">
          <button type="button" autoFocus onClick={() => onAccept(call.callId)} className="inline-flex min-h-[52px] items-center gap-2 rounded-full bg-green-600 px-6 py-3 font-bold text-white hover:bg-green-700"><FaPhone /> {t('call_notification.accept', 'Answer')}</button>
          <button type="button" onClick={() => onReject(call.callId)} className="inline-flex min-h-[52px] items-center gap-2 rounded-full bg-red-600 px-6 py-3 font-bold text-white hover:bg-red-700"><FaPhoneSlash /> {t('call_notification.reject', 'Decline')}</button>
        </div>
      </div>
    </div>
  ) : null;
  if (overlay) return createPortal(overlay, document.body);
  return createPortal(
    <div role="region" aria-label={t('call_notification.call_window', 'Call notification')} className="rh-call-window rh-call-window--notification overflow-y-auto overscroll-contain rounded-2xl border border-gray-100 bg-white p-4 shadow-2xl">
      <div className="flex items-start gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary-50 text-primary-700">
          <FaPhone />
        </div>

        <div className="min-w-0 flex-1">
          <p className="break-words text-sm font-semibold text-gray-900">{title}</p>
          <p className="mt-1 text-sm text-gray-600">
            {isIncoming
              ? call.callType === 'virtual_tour'
                ? t('call_notification.requesting_property_tour', '{{name}} is requesting a live property tour.', {
                    name: call.caller?.full_name || t('call_notification.a_user', 'A user'),
                  })
                : t('call_notification.wants_to_connect', '{{name}} wants to connect with you.', {
                    name: call.caller?.full_name || t('call_notification.a_user', 'A user'),
                  })
              : isAcceptedNotice
                ? t('call_notification.accepted_notice', 'The call request has been accepted.')
                : call.receiverAlerted
                  ? t('call_notification.receiver_ringing', 'Ringing…')
                  : t('call_notification.reaching_receiver', 'Connecting to the receiver…')}
          </p>

          {call.propertyTitle && (
            <p className="mt-2 break-words rounded-lg bg-gray-50 px-2 py-1 text-xs text-gray-600">
              {t('call_notification.property', 'Property: {{title}}', { title: call.propertyTitle })}
            </p>
          )}

          {soundBlocked && <button type='button' onClick={onEnableSound} className='mt-3 rounded-lg border px-3 py-2 text-sm'>Enable call sounds</button>}
          <div className="mt-4 flex flex-wrap gap-2">
            {isIncoming && (
              <>
                <button
                  type="button"
                  onClick={() => onAccept(call.callId)}
                  className="inline-flex items-center gap-2 rounded-lg bg-green-600 px-3 py-2 text-sm font-semibold text-white transition hover:bg-green-700"
                >
                  <FaPhone className="text-xs" />
                  {t('call_notification.accept', 'Accept')}
                </button>
                <button
                  type="button"
                  onClick={() => onReject(call.callId)}
                  className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white transition hover:bg-red-700"
                >
                  <FaPhoneSlash className="text-xs" />
                  {t('call_notification.reject', 'Reject')}
                </button>
              </>
            )}

            {(isOutgoing || isAcceptedNotice) && (
              <button
                type="button"
                onClick={() => onEnd(call.callId)}
                className="inline-flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-sm font-semibold text-gray-700 transition hover:bg-gray-50"
              >
                <FaTimes className="text-xs" />
                {isOutgoing
                  ? t('call_notification.cancel', 'Cancel')
                  : t('call_notification.close', 'Close')}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default CallNotification;
