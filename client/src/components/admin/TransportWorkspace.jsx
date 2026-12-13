import React, { useCallback, useEffect, useState } from 'react';
import { FaBell, FaEnvelope } from 'react-icons/fa';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import api from '../../services/api';

const route = service => service === 'fumigation' ? '/fumigation-admin/workspace' : '/transportation-admin/workspace';
const title = service => service === 'fumigation' ? 'Fumigation & cleaning' : 'Transport';
const changed = 'rentalhub:transport-alerts-changed';
export const isTransportDashboard = path => /^\/(?:super-admin\/transportation|admin\/transportation(?:\/(?:state|zonal))?|super-admin\/fumigation-cleaning|admin\/fumigation-cleaning(?:\/(?:state|zonal|super))?)\/?$/.test(path);

const request = async (path, config) => (await api.get(path, config)).data.data;
const errorText = error => error.response?.data?.message || 'Could not load the transport workspace.';

function useAlerts(service) {
  const endpoint = route(service);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const refresh = useCallback(async signal => {
    try {
      const result = await request(endpoint, { signal });
      if (!signal?.aborted) { setData(result); setError(''); }
    } catch (error) {
      if (!signal?.aborted) setError(errorText(error));
    }
  }, [endpoint]);
  useEffect(() => {
    const controller = new AbortController();
    const load = () => { if (document.visibilityState !== 'hidden') void refresh(controller.signal); };
    void refresh(controller.signal);
    const timer = window.setInterval(load, 30000);
    window.addEventListener(changed, load);
    document.addEventListener('visibilitychange', load);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener(changed, load);
      document.removeEventListener('visibilitychange', load);
    };
  }, [refresh]);
  return { data, error };
}

const badge = count => count > 99 ? '99+' : count;
export function TransportHeaderActions() {
  const { pathname } = useLocation();
  const service = pathname.includes('fumigation-cleaning') ? 'fumigation' : 'transport';
  const { data } = useAlerts(service);
  return (
    <>
      <Link to={pathname + '?transportView=messages#transport-workspace'} aria-label={title(service) + ' messages'} className="rounded-xl p-2.5 text-gray-600 hover:bg-primary-50">
        <FaEnvelope aria-hidden="true" />
      </Link>
      <Link to={pathname + '?transportView=alerts#transport-workspace'} aria-label={title(service) + ' alerts, ' + (data?.unread ?? 0) + ' unread'} className="relative rounded-xl p-2.5 text-gray-600 hover:bg-primary-50">
        <FaBell aria-hidden="true" />
        {data?.unread > 0 && <span className="absolute -right-1 -top-1 rounded-full bg-red-600 px-1.5 text-xs font-semibold text-white">{badge(data.unread)}</span>}
      </Link>
    </>
  );
}

function BookingContext({ id, service }) {
  const [booking, setBooking] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    request((service === 'fumigation' ? route(service) + '/bookings/' : '/transportation-admin/bookings/') + id, { signal: controller.signal })
      .then(setBooking).catch(err => { if (!controller.signal.aborted) setError(errorText(err)); });
    return () => controller.abort();
  }, [id, service]);
  if (error) return <p role="alert">{error}</p>;
  if (!booking) return <p>Loading booking…</p>;
  return (
    <dl className="grid gap-2 rounded-lg bg-slate-50 p-3 text-sm sm:grid-cols-2">
      {service === 'fumigation' ? <div><dt className="font-semibold">Service address</dt><dd>{booking.service_address}</dd></div> : <><div><dt className="font-semibold">Pickup</dt><dd>{booking.pickup_address}</dd></div><div><dt className="font-semibold">Destination</dt><dd>{booking.destination_address}</dd></div></>}
      <div><dt className="font-semibold">Booking status</dt><dd>{booking.booking_status}</dd></div>
      <div><dt className="font-semibold">Customer</dt><dd>{booking.tenant_name}</dd></div>
    </dl>
  );
}

function Conversation({ ticket, canEscalate, onEscalated, service }) {
  const [replies, setReplies] = useState(null);
  const [more, setMore] = useState(false);
  const [message, setMessage] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const base = '/support/tickets/' + ticket.id;
  const load = useCallback(async (offset = 0, signal) => {
    try {
      const { data } = await api.get(base + '/conversation', { params: { workspace: service, limit: 100, offset }, signal });
      const list = data.replies || data.data || [];
      setReplies(current => offset ? [...current, ...list] : list);
      setMore(list.length === 100);
    } catch (err) { if (!signal?.aborted) setError(errorText(err)); }
  }, [base, service]);
  useEffect(() => {
    const controller = new AbortController();
    void load(0, controller.signal);
    return () => controller.abort();
  }, [load]);
  const submit = async (event, national = false) => {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      if (national) {
        await api.post(base + '/escalate-' + service + '-national', { note: note.trim() });
        setNote('');
        onEscalated();
      } else {
        await api.post(base + '/reply?workspace=' + service, { message: message.trim() });
        setMessage('');
        await load();
      }
    } catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  };
  return (
    <div className="space-y-3 border-t border-slate-200 p-4 text-sm">
      <p className="whitespace-pre-wrap break-words">{ticket.description}</p>
      {ticket.transport_national_note && <p className="rounded bg-amber-50 p-2">National handoff · {ticket.transport_national_note}</p>}
      {ticket.booking_id && <BookingContext key={ticket.booking_id} id={ticket.booking_id} service={service} />}
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {!replies && !error && <p>Loading conversation…</p>}
      {replies?.map(reply => (
        <div key={reply.id} className="rounded-lg bg-slate-50 p-3">
          <strong>{reply.author_name || 'Customer'}</strong> <span>{new Date(reply.created_at).toLocaleString()}</span>
          <p className="whitespace-pre-wrap break-words">{reply.message}</p>
          {reply.attachment_url?.startsWith('/uploads/tickets/') && <a href={reply.attachment_url} className="underline">Open attachment</a>}
        </div>
      ))}
      {more && <button type="button" className="btn btn-secondary" onClick={() => load(replies.length)}>Load more replies</button>}
      {ticket.is_whatsapp ? <p>Reply from the WhatsApp support inbox.</p> : (
        <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
          <textarea aria-label="Reply" placeholder="Write a reply" className="min-w-0 flex-1 rounded border p-2" value={message} maxLength={5000} onChange={event => setMessage(event.target.value)} />
          <button className="btn btn-primary" disabled={busy || !message.trim()}>Send reply</button>
        </form>
      )}
      {canEscalate && !ticket.transport_national_escalated_at && !['resolved', 'closed'].includes(ticket.status) && (
        <form onSubmit={event => submit(event, true)} className="flex flex-wrap items-end gap-2">
          <input aria-label="Reason for national handoff" placeholder="Reason for national handoff" className="min-w-0 flex-1 rounded border p-2" value={note} maxLength={1000} onChange={event => setNote(event.target.value)} />
          <button className="btn btn-secondary" disabled={busy || !note.trim()}>Escalate to national</button>
        </form>
      )}
    </div>
  );
}

export default function TransportWorkspace({ service = 'transport' }) {
  const endpoint = route(service);
  const { data, error } = useAlerts(service);
  const [params, setParams] = useSearchParams();
  const view = params.get('transportView');
  const ticketId = Number(params.get('transportTicket'));
  const [messages, setMessages] = useState(null);
  const [messageError, setMessageError] = useState('');
  const [bookingId, setBookingId] = useState(null);
  const open = (next, id) => {
    const query = new URLSearchParams(params);
    query.set('transportView', next);
    if (id) query.set('transportTicket', id); else query.delete('transportTicket');
    setParams(query); setBookingId(null);
  };
  const loadMessages = useCallback(async signal => {
    try {
      const result = await request(endpoint, { params: { view: 'messages' }, signal });
      if (!signal?.aborted) { setMessages(result); setMessageError(''); }
    } catch (err) {
      if (!signal?.aborted) setMessageError(errorText(err));
    }
  }, [endpoint]);
  useEffect(() => {
    if (view !== 'messages') return undefined;
    const controller = new AbortController();
    void loadMessages(controller.signal);
    return () => controller.abort();
  }, [loadMessages, view]);
  const openAlert = async alert => {
    try {
      await api.post(endpoint + '/alerts/read', { key: alert.key });
      window.dispatchEvent(new Event(changed));
    } catch (err) { setMessageError(errorText(err)); return; }
    if (alert.ticket_id) open('messages', alert.ticket_id);
    else setBookingId(alert.booking_id);
  };
  return (
    <section id="transport-workspace" className="space-y-3 rounded-xl border bg-white p-4">
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-secondary inline-flex items-center gap-2" onClick={() => open('messages')}><FaEnvelope aria-hidden="true" />{title(service)} messages</button>
        <button className="btn btn-secondary inline-flex items-center gap-2" onClick={() => open('alerts')}><FaBell aria-hidden="true" />{title(service)} alerts {data?.unread > 0 && <span className="rounded-full bg-red-600 px-2 text-xs text-white">{badge(data.unread)}</span>}</button>
      </div>
      {view === 'messages' && (
        <div className="space-y-2">
          {messageError && <p role="alert">{messageError}</p>}
          {!messages && !messageError && <p>Loading transport messages…</p>}
          {messages?.tickets.length === 0 && <p>No transport conversations in your queue.</p>}
          {messages?.tickets.map(ticket => (
            <div key={ticket.id} className="rounded-lg border">
              <button className="block w-full p-3 text-left" aria-expanded={ticketId === ticket.id} onClick={() => open('messages', ticketId === ticket.id ? null : ticket.id)}>
                <strong className="block">{ticket.subject}</strong>
                <span className="text-sm text-slate-600">{ticket.customer_name || 'Customer'} · {ticket.booking_id ? 'Booking #' + ticket.booking_id : 'Support ticket #' + ticket.id}</span>
              </button>
              {ticketId === ticket.id && <Conversation ticket={ticket} canEscalate={messages.can_escalate} onEscalated={() => loadMessages()} service={service} />}
            </div>
          ))}
        </div>
      )}
      {view === 'alerts' && (
        <div className="space-y-2">
          {(error || messageError) && <p role="alert">{error || messageError}</p>}
          {!data && !error && <p>Loading transport alerts…</p>}
          {data?.alerts.length === 0 && <p>No transport alerts for your team.</p>}
          {data?.alerts.map(alert => (
            <button key={alert.key} className="block w-full rounded-lg border p-3 text-left" onClick={() => openAlert(alert)}>
              <strong>{alert.title}</strong> {!alert.is_read && <span className="text-blue-700">· Unread</span>}
              <span className="block text-sm text-slate-600">{alert.ticket_id ? 'Ticket #' + alert.ticket_id : 'Booking #' + alert.booking_id} · {new Date(alert.at).toLocaleString()}</span>
            </button>
          ))}
          {bookingId && <BookingContext key={bookingId} id={bookingId} service={service} />}
        </div>
      )}
    </section>
  );
}
