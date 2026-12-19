import React, { useEffect, useRef, useState } from 'react';
import {
  SUCCESS_AUTO_DISMISS_MS,
  informationQueue,
} from './informationMessages';
import './InformationMessages.css';

/**
 * Amana RentalHub information messages (approved 2026-12-19).
 * Important = centred modal with Close. Success = centred card that
 * disappears by itself. Ordinary = persistent closable card.
 * Classification/queue/dedupe live in informationMessages.js.
 * Layers sit below the call window (z-index 9000) so a message can
 * never cover active call controls.
 */

export function installInformationMessages(toast) {
  if (!toast || toast.__amanaInformationInstalled) return toast;
  const emit = (type) => (content, options = {}) => {
    const message =
      typeof content === 'string' || typeof content === 'number'
        ? String(content)
        : '';
    const item = informationQueue.push({
      type,
      title: options.title,
      message,
      importance: options.importance,
      actionLabel: options.actionLabel,
      onAction: options.onAction,
      onClose: options.onClose,
    });
    return item ? item.id : null;
  };
  toast.success = emit('success');
  toast.error = emit('error');
  toast.info = emit('info');
  toast.warn = emit('warning');
  toast.warning = emit('warning');
  toast.dismiss = () => informationQueue.clearSuccess();
  toast.__amanaInformationInstalled = true;
  return toast;
}

export default function InformationMessages() {
  const [state, setState] = useState(() => informationQueue.getState());
  const closeRef = useRef(null);
  const returnFocusRef = useRef(null);
  const importantId = state.important ? state.important.id : null;

  useEffect(() => informationQueue.subscribe(setState), []);

  useEffect(() => {
    if (!state.success || state.important) return undefined;
    const timer = setTimeout(
      () => informationQueue.clearSuccess(state.success.id),
      SUCCESS_AUTO_DISMISS_MS
    );
    return () => clearTimeout(timer);
  }, [state.success, state.important]);

  useEffect(() => {
    if (!importantId) return undefined;
    returnFocusRef.current = document.activeElement;
    const focusTimer = setTimeout(() => closeRef.current?.focus(), 0);
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        informationQueue.closeImportant();
      }
      if (event.key === 'Tab') {
        const dialog = closeRef.current?.closest('[role="dialog"]');
        const focusables = dialog
          ? dialog.querySelectorAll('button:not([disabled])')
          : [];
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKeyDown, true);
      const target = returnFocusRef.current;
      if (target && typeof target.focus === 'function' && document.contains(target)) {
        target.focus();
      }
    };
  }, [importantId]);

  const { important, ordinary, success } = state;

  return (
    <>
      {ordinary.length > 0 && (
        <div className="amana-info-stack" aria-label="Information messages">
          {ordinary.map((item) => (
            <div
              key={item.id}
              className={`amana-info-card amana-info-card--${item.type}`}
              role="status"
            >
              <div className="amana-info-card__body">
                {item.title && <strong>{item.title}</strong>}
                {item.message && item.message !== item.title && <span>{item.message}</span>}
              </div>
              <button
                type="button"
                className="amana-info-card__close"
                aria-label="Close information"
                onClick={() => informationQueue.closeOrdinary(item.id)}
              >
                Close
              </button>
            </div>
          ))}
        </div>
      )}

      {success && !important && (
        <div className="amana-info-success-wrap" aria-hidden="false">
          <div className="amana-info-success" role="status" aria-live="polite">
            <span className="amana-info-success__icon" aria-hidden="true">✓</span>
            {success.title && <strong>{success.title}</strong>}
            {success.message && success.message !== success.title && (
              <span>{success.message}</span>
            )}
          </div>
        </div>
      )}

      {important && (
        <div className="amana-info-backdrop">
          <div
            className="amana-info-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="amana-info-modal-title"
            aria-describedby={important.message ? 'amana-info-modal-body' : undefined}
          >
            <div className="amana-info-modal__header">
              <span className="amana-info-modal__brand">Amana RentalHub</span>
              <h2 id="amana-info-modal-title">
                {important.title || 'Important information'}
              </h2>
            </div>
            {important.message && important.message !== important.title && (
              <div className="amana-info-modal__body" id="amana-info-modal-body">
                <p>{important.message}</p>
              </div>
            )}
            <div className="amana-info-modal__actions">
              {important.actionLabel && important.onAction && (
                <button
                  type="button"
                  className="amana-info-modal__action"
                  onClick={() => {
                    const action = important.onAction;
                    informationQueue.closeImportant();
                    action();
                  }}
                >
                  {important.actionLabel}
                </button>
              )}
              <button
                type="button"
                ref={closeRef}
                className="amana-info-modal__close"
                onClick={() => informationQueue.closeImportant()}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
