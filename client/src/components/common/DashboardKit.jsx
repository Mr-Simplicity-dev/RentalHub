import React from 'react';
import { Link } from 'react-router-dom';

/**
 * DashboardKit — shared web role-dashboard layout, extracted from the
 * SuperAdminDashboard pattern: mint status card, four circular quick
 * actions, amber GO alert bar, white service grid and a navy promo card.
 * RentalHub colours: blue actions, green GO, gold alert/promo accent, navy text.
 *
 * actions / services: [{ label, to } | { label, onClick }] (first 4 actions shown)
 * alert: { message, to | onClick }   promo: { title, body, cta, to | onClick }
 */
const scrollToId = (id) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

const Action = ({ item, circular }) => {
  const inner = circular ? (
    <>
      <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-blue-600 font-bold text-white shadow-sm transition group-hover:bg-blue-700">
        {String(item.label || '?').trim().charAt(0).toUpperCase()}
      </span>
      <span className="mt-1 block text-xs font-semibold text-blue-950">{item.label}</span>
    </>
  ) : (
    <span className="block rounded-xl bg-emerald-50/70 px-2 py-3 text-xs font-semibold text-blue-950 transition hover:bg-emerald-100">
      {item.label}
    </span>
  );
  const cls = 'group min-h-11 w-full text-center focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 rounded-2xl';
  return item.to ? (
    <Link to={item.to} className={cls} aria-label={item.label}>{inner}</Link>
  ) : (
    <button type="button" onClick={item.onClick || (() => scrollToId(item.scrollTo))} className={cls} aria-label={item.label}>{inner}</button>
  );
};

const Cta = ({ item, children, className }) =>
  item?.to ? (
    <Link to={item.to} className={className}>{children}</Link>
  ) : (
    <button type="button" onClick={item?.onClick || (() => scrollToId(item?.scrollTo))} className={className}>{children}</button>
  );

export default function DashboardKit({ title, scope, actions = [], alert, services = [], promo }) {
  const main = actions.filter(Boolean).slice(0, 4);
  const grid = services.filter(Boolean).slice(0, 8);
  if (!main.length && !grid.length) return null;
  return (
    <section aria-label={`${title || 'Dashboard'} quick actions`} className="mb-4 rounded-3xl bg-emerald-50 p-4 text-slate-900 shadow-sm ring-1 ring-emerald-100">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong className="text-blue-950">{title}</strong>
        {scope ? <span className="text-sm font-medium text-emerald-800">{scope}</span> : null}
      </div>

      {main.length > 0 && (
        <div className="mt-4 grid grid-cols-4 gap-3 text-center">
          {main.map((item) => <Action key={item.label} item={item} circular />)}
        </div>
      )}

      {alert?.message && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-amber-100 px-4 py-3 ring-1 ring-amber-200">
          <span className="font-semibold text-blue-950">{alert.message}</span>
          <Cta item={alert} className="inline-flex min-h-11 items-center rounded-full bg-emerald-600 px-5 font-bold text-white transition hover:bg-emerald-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-800">
            GO
          </Cta>
        </div>
      )}

      {grid.length > 0 && (
        <div className="mt-4 grid grid-cols-2 gap-2 rounded-3xl bg-white p-4 text-center sm:grid-cols-4">
          {grid.map((item) => <Action key={item.label} item={item} />)}
        </div>
      )}

      {promo?.title && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-3xl bg-gradient-to-r from-blue-950 via-blue-900 to-emerald-900 px-5 py-4 text-white">
          <div className="min-w-0">
            <p className="font-bold text-amber-300">{promo.title}</p>
            {promo.body ? <p className="mt-0.5 text-sm text-blue-100">{promo.body}</p> : null}
          </div>
          {(promo.to || promo.onClick || promo.scrollTo) && (
            <Cta item={promo} className="inline-flex min-h-11 shrink-0 items-center rounded-full bg-amber-400 px-5 text-sm font-bold text-blue-950 transition hover:bg-amber-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-200">
              {promo.cta || 'Open'}
            </Cta>
          )}
        </div>
      )}
    </section>
  );
}
