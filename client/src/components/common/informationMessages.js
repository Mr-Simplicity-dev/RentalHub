/**
 * Amana RentalHub information-message policy (approved 2026-12-19).
 *
 * Three presentation levels, decided deterministically here so web and
 * APK/iOS behave the same:
 *  - "important": centred modal, stays until the user presses Close.
 *    Security/auth blockers, payment/money danger, permission/NIN/MFA/
 *    survey gates, account/legal restriction, irreversible failure.
 *  - "success": centred success card, auto-dismisses after ~2.5s,
 *    no Close press, does not block work underneath.
 *  - "ordinary": persistent readable card with a Close button for
 *    routine errors/warnings/info (validation, load failures, ...).
 *    It does not vanish in 3 seconds and does not block the app.
 *
 * A caller may override with an explicit importance:
 *   web:    toast.error(msg, { importance: 'important' })
 *   mobile: Toast.show({ type: 'error', text1: msg, props: { importance: 'important' } })
 * Explicit importance always wins over the text rules below.
 */

export const SUCCESS_AUTO_DISMISS_MS = 2500;
export const MAX_ORDINARY_VISIBLE = 3;
export const DEDUPE_WINDOW_MS = 4000;

export const IMPORTANT_PATTERNS = [
  // Security / auth blockers
  /security check/i,
  /two[-\s]?factor|2fa|multi[-\s]?factor|\bmfa\b/i,
  /session (has )?expired|signed out for security|impersonat/i,
  /suspicious (activity|sign|login)/i,
  // Permission / verification gates
  /\bnin\b|national identity/i,
  /identity verification|verify your identity|verification (is )?required/i,
  /complete (the |your )?(survey|verification|kyc)/i,
  /permission denied|not authori[sz]ed|unauthori[sz]ed|access denied|forbidden/i,
  /not allowed to|you (do not|don't) have (permission|access)/i,
  // Account / legal restriction
  /account (is )?(suspended|restricted|locked|disabled|blocked|frozen)/i,
  /legal (action|notice|restriction)|court order/i,
  // Payment / money danger or failure
  /payment (failed|declined|rejected|unsuccessful|could not)/i,
  /withdrawal (failed|rejected|declined|blocked)/i,
  /refund (failed|rejected|declined)/i,
  /insufficient (balance|funds)/i,
  /escrow (failed|error|dispute|held|frozen)/i,
  /bank account (could not|failed|invalid|rejected)/i,
  /charged twice|double charge|debit(ed)? (but|without)/i,
  // Irreversible / destructive failure
  /cannot be undone|irreversible|permanently (delete|remove)/i,
  /(delete|deletion|cancellation) failed/i,
];

// Routine failures stay ordinary even when they mention money/security
// nouns: "Failed to load payments" must not block the whole app.
export const ROUTINE_PATTERNS = [
  /failed to (load|fetch|get|retrieve|refresh)/i,
  /could not (load|fetch|retrieve)/i,
  /please (enter|select|fill|provide|choose|add|upload)/i,
  /is required|are required|invalid (email|phone|format|input|date)/i,
  /try again (later|in)/i,
  /no internet|network (error|unavailable)|offline/i,
];

export function normalizeText(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

export function classifyInformationMessage(input) {
  const { type, title, message, importance } = input || {};
  if (importance === 'important' || importance === 'ordinary' || importance === 'success') {
    return importance;
  }
  const kind = String(type || 'info').toLowerCase();
  if (kind === 'success') return 'success';
  const text = `${normalizeText(title)} ${normalizeText(message)}`.trim();
  if (!text) return 'ordinary';
  const important = IMPORTANT_PATTERNS.some((pattern) => pattern.test(text));
  if (important && !ROUTINE_PATTERNS.some((pattern) => pattern.test(text))) {
    return 'important';
  }
  // The login security-check wording must never fall through to ordinary,
  // even if a future routine pattern happens to match it.
  if (/security check/i.test(text)) return 'important';
  return 'ordinary';
}

let nextId = 1;

export function createInformationQueue(options) {
  const now = (options && options.now) || (() => Date.now());
  let state = {
    important: null, // currently shown important modal
    importantQueue: [],
    ordinary: [], // persistent closable cards, newest last
    success: null,
  };
  const seen = new Map(); // dedupe key -> timestamp
  const listeners = new Set();

  function snapshot() {
    return {
      important: state.important,
      importantQueueLength: state.importantQueue.length,
      ordinary: state.ordinary.slice(),
      success: state.success,
    };
  }
  function emit() {
    const snap = snapshot();
    listeners.forEach((listener) => listener(snap));
  }
  function isDuplicate(key) {
    const at = seen.get(key);
    return at !== undefined && now() - at < DEDUPE_WINDOW_MS;
  }

  return {
    subscribe(listener) {
      listeners.add(listener);
      listener(snapshot());
      return () => listeners.delete(listener);
    },
    getState: snapshot,
    push(input) {
      const title = normalizeText(input && input.title);
      const message = normalizeText(input && input.message);
      const text = message || title;
      if (!text) return null;
      const level = classifyInformationMessage(input);
      const key = `${level}|${String((input && input.type) || '').toLowerCase()}|${title}|${message}`;
      if (isDuplicate(key)) return null;
      seen.set(key, now());
      const item = {
        id: nextId++,
        level,
        type: String((input && input.type) || 'info').toLowerCase(),
        title,
        message,
        actionLabel: normalizeText(input && input.actionLabel) || null,
        onAction: input && typeof input.onAction === 'function' ? input.onAction : null,
        onClose: input && typeof input.onClose === 'function' ? input.onClose : null,
        createdAt: now(),
      };
      if (level === 'important') {
        // One important modal at a time; later ones queue. A success card
        // must never cover it, so any visible success is cleared.
        state = { ...state, success: null };
        if (state.important) state = { ...state, importantQueue: [...state.importantQueue, item] };
        else state = { ...state, important: item };
      } else if (level === 'success') {
        // Success never queues behind or covers an important modal.
        if (state.important) return null;
        state = { ...state, success: item };
      } else {
        const ordinary = [...state.ordinary, item].slice(-MAX_ORDINARY_VISIBLE);
        state = { ...state, ordinary };
      }
      emit();
      return item;
    },
    closeImportant() {
      const closing = state.important;
      const [next, ...rest] = state.importantQueue;
      state = { ...state, important: next || null, importantQueue: rest };
      emit();
      if (closing && closing.onClose) closing.onClose();
      return closing;
    },
    closeOrdinary(id) {
      const closing = state.ordinary.find((item) => item.id === id) || null;
      state = { ...state, ordinary: state.ordinary.filter((item) => item.id !== id) };
      emit();
      if (closing && closing.onClose) closing.onClose();
      return closing;
    },
    clearSuccess(id) {
      if (!state.success) return null;
      if (id !== undefined && state.success.id !== id) return null;
      const closing = state.success;
      state = { ...state, success: null };
      emit();
      return closing;
    },
    clearAll() {
      state = { important: null, importantQueue: [], ordinary: [], success: null };
      seen.clear();
      emit();
    },
  };
}

// Singleton used by the app-root presentation layer on each platform.
export const informationQueue = createInformationQueue();

