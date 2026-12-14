import React, { useEffect, useState } from 'react';

export default function CallParticipantPicker({ callId, searchPeople, addPerson, t }) {
  const [query, setQuery] = useState('');
  const [result, setResult] = useState(null);
  const [pending, setPending] = useState(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let current = true;
    const timer = setTimeout(async () => {
      try {
        const next = await searchPeople(callId, query);
        if (current) setResult({ query, ...next });
      } catch {
        if (current) setResult({ query, success: false });
      }
    }, 350);
    return () => { current = false; clearTimeout(timer); };
  }, [callId, query, retry, searchPeople]);

  const shown = result?.query === query ? result : null;
  return (
    <section className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
      <label className="block text-sm font-medium text-slate-800">
        {t('audio_call.search_participant', 'Search eligible people by name')}
        <input type="search" autoComplete="off" maxLength={80} value={query}
          onChange={event => { setQuery(event.target.value); setResult(null); }}
          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900" />
      </label>
      {!shown ? <p role="status" className="mt-2 text-sm">{t('audio_call.loading_people', 'Looking for eligible people…')}</p>
        : !shown.success ? <div className="mt-2 text-sm" role="status">
          {shown.message || t('audio_call.people_unavailable', 'Could not load eligible people.')}
          <button type="button" className="ml-2 underline" onClick={() => { setResult(null); setRetry(value => value + 1); }}>
            {t('audio_call.retry_people', 'Try again')}
          </button>
        </div>
        : shown.full ? <p role="status" className="mt-2 text-sm">{t('audio_call.room_full', 'This call is full.')}</p>
        : !shown.people?.length ? <p role="status" className="mt-2 text-sm">{t('audio_call.no_eligible_people', 'No eligible people match your search.')}</p>
        : <ul className="mt-2 max-h-52 space-y-1 overflow-y-auto">
          {shown.people.map(person => <li key={person.id}>
            <button type="button" disabled={pending !== null}
              className="flex w-full items-center justify-between gap-2 rounded-lg border bg-white px-3 py-2 text-left text-sm disabled:opacity-60"
              onClick={async () => { setPending(person.id); try { await addPerson(person.id); } finally { setPending(null); } }}>
              <span className="min-w-0 break-words"><strong className="block">{person.name}</strong>{person.role}</span>
              <span className="shrink-0">{pending === person.id ? t('audio_call.inviting_person', 'Inviting…') : t('audio_call.invite_person', 'Invite')}</span>
            </button>
          </li>)}
        </ul>}
    </section>
  );
}
