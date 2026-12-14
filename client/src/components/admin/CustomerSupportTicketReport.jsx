import React, { useEffect, useState } from 'react';
import api from '../../services/api';

const metrics = [
  ['Total tickets', 'total_tickets'],
  ['Open', 'open_tickets'],
  ['In progress', 'in_progress_tickets'],
  ['Resolved', 'closed_tickets'],
  ['Escalated', 'escalated_tickets'],
  ['Unassigned', 'unassigned_tickets'],
  ['Support staff', 'pool_admins'],
  ['Average response (hours)', 'avg_response_hours'],
];

export default function CustomerSupportTicketReport() {
  const [report, setReport] = useState(null);
  const [revision, setRevision] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const request = new AbortController();
    api.get('/support/admin/dashboard', { signal: request.signal }).then(({ data }) => {
      if (!request.signal.aborted) setReport(data);
    }).catch(() => {
      if (!request.signal.aborted) setFailed(true);
    });
    return () => request.abort();
  }, [revision]);

  return (
    <section aria-label="Ticket report" className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">Ticket report</h2>
          {report?.level === 'zone' && <p className="mt-1 text-sm text-gray-600">Tickets in the queues your zone can access.</p>}
        </div>
        <button type="button" disabled={!report && !failed} className="btn btn-outline text-sm" onClick={() => {
          setReport(null);
          setFailed(false);
          setRevision(value => value + 1);
        }}>Refresh report</button>
      </div>
      {failed ? <p role="alert" className="mt-3 text-sm text-red-700">Could not load the ticket report. Refresh to try again.</p>
        : !report ? <p role="status" className="mt-3 text-sm text-gray-600">Loading ticket report…</p>
        : <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {metrics.map(([label, key]) => (
            <div key={key} className="rounded-lg border border-gray-200 bg-gray-50 p-3">
              <dt className="text-sm text-gray-600">{label}</dt>
              <dd className="mt-1 text-xl font-semibold text-gray-900">{report.dashboard?.[key] ?? '—'}</dd>
            </div>
          ))}
        </dl>}
    </section>
  );
}
