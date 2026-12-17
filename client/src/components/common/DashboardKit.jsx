import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  FaBalanceScale, FaBroadcastTower, FaBroom, FaBuilding, FaCalculator,
  FaCalendarAlt, FaChartLine, FaCheckCircle, FaClipboardCheck,
  FaClipboardList, FaCog, FaDownload, FaEnvelope, FaExchangeAlt,
  FaExclamationTriangle, FaEye, FaEyeSlash, FaGavel, FaHeadset, FaHistory,
  FaHome, FaIdCard, FaLock, FaMapMarkerAlt, FaMoneyBillWave, FaPhone,
  FaReceipt, FaSearch, FaSprayCan, FaStar, FaSyncAlt, FaThLarge,
  FaToggleOn, FaTools, FaTruck, FaUserTie, FaUsers, FaWallet,
} from 'react-icons/fa';

/**
 * DashboardKit — the single integrated web role-dashboard header, replacing
 * the old hero + quick-navigation + service-grid stack: navy overview /
 * status hero in the old navy hero style (slate-900 to blue-950, white
 * title/balance, mint scope/eye accents, gold balance label; hide/show
 * balance where earnings exist), then four circular icon actions, one
 * amber GO alert, and one icon service grid.
 * Only the overview/status area is navy. Everything below it keeps the
 * original existing RentalHub colours/design: mint card, blue actions,
 * green GO/accent, gold alert, navy text. No purple, no letter circles.
 *
 * actions / services: [{ label, to | onClick | scrollTo, icon?, value? }]
 *   icon is a react-icons component; when omitted a proper icon is chosen
 *   from the label. Services repeating an action's label/destination are
 *   dropped so nothing is shown twice.
 * balance: { label, value, detail?, testId? } — shown with an eye toggle.
 * alert: { message, to | onClick | scrollTo }
 * promo: { title, body, cta, to | onClick | scrollTo } — only pass when it
 *   does not repeat the alert/actions.
 * activeValue: current tab value; matching action/service is highlighted.
 */
const scrollToId = (id) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

// Label keyword -> icon. First match wins, so order matters.
const ICON_RULES = [
  [/withdraw|payout/, FaMoneyBillWave],
  [/earning|commission|wallet|balance/, FaWallet],
  [/frozen|freeze/, FaLock],
  [/transaction|payment|receipt/, FaReceipt],
  [/calculator|fee/, FaCalculator],
  [/statement|download|export/, FaDownload],
  [/history|audit|log|activity/, FaHistory],
  [/approval|verify|verification|identity|compliance|check/, FaCheckCircle],
  [/property|properties|landlord|home|housing/, FaHome],
  [/add|create|new/, FaBuilding],
  [/user|agent|admin pool|state admins|people/, FaUsers],
  [/lawyer|legal|case|evidence|gavel/, FaGavel],
  [/message|chat|inbox/, FaEnvelope],
  [/ticket|support|help|assistance/, FaHeadset],
  [/voice|call|phone/, FaPhone],
  [/escalation|alert|incident|flag|fraud/, FaExclamationTriangle],
  [/report|analytics|metric|ranking|performance|chart|overview/, FaChartLine],
  [/booking|calendar|cycle|interview|schedule/, FaCalendarAlt],
  [/tracking|fleet|radar|route|transport|move/, FaTruck],
  [/fumigat|spray/, FaSprayCan],
  [/clean/, FaBroom],
  [/coverage|jurisdiction|location|zone|state|map|territory/, FaMapMarkerAlt],
  [/applicant|recruit|role/, FaUserTie],
  [/survey|conduct/, FaClipboardCheck],
  [/sitemap|seo|search|ping|google/, FaSearch],
  [/regenerat|refresh|sync/, FaSyncAlt],
  [/broadcast|announce/, FaBroadcastTower],
  [/profile|staff|identity card/, FaIdCard],
  [/tenancy|migration|queue/, FaExchangeAlt],
  [/inspection|assigned|review/, FaClipboardList],
  [/service/, FaTools],
  [/setting|config|health|system/, FaCog],
  [/rating|star/, FaStar],
  [/code of conduct|conduct/, FaBalanceScale],
  [/recruitment|open|close/, FaToggleOn],
  [/dashboard|home/, FaThLarge],
];

export const dashboardIconFor = (label) => {
  const text = String(label || '').toLowerCase();
  const rule = ICON_RULES.find(([pattern]) => pattern.test(text));
  return rule ? rule[1] : FaThLarge;
};

const itemKey = (item) => String(item?.label || '').trim().toLowerCase();
const itemDest = (item) => item?.to || item?.scrollTo || (item?.value ? `value:${item.value}` : '');

const Action = ({ item, circular, active }) => {
  const Icon = item.icon || dashboardIconFor(item.label);
  const inner = circular ? (
    <>
      <span
        className={`mx-auto flex h-14 w-14 items-center justify-center rounded-full text-xl text-white shadow-sm transition ${
          active ? 'bg-emerald-600 ring-2 ring-emerald-700 ring-offset-2 ring-offset-emerald-50' : 'bg-blue-600 group-hover:bg-blue-700'
        }`}
      >
        <Icon aria-hidden="true" />
      </span>
      <span className="mt-1 block text-xs font-semibold text-blue-950">{item.label}</span>
    </>
  ) : (
    <span
      className={`flex min-h-11 flex-col items-center justify-center gap-1 rounded-xl px-2 py-3 text-xs font-semibold transition ${
        active ? 'bg-blue-600 text-white' : 'bg-emerald-50/70 text-blue-950 hover:bg-emerald-100'
      }`}
    >
      <Icon aria-hidden="true" className={`text-lg ${active ? 'text-white' : 'text-blue-700'}`} />
      {item.label}
    </span>
  );
  const cls = 'group min-h-11 w-full text-center focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 rounded-2xl';
  return item.to ? (
    <Link to={item.to} className={cls} aria-label={item.label} aria-current={active ? 'page' : undefined}>{inner}</Link>
  ) : (
    <button type="button" onClick={item.onClick || (() => scrollToId(item.scrollTo))} className={cls} aria-label={item.label} aria-current={active ? 'page' : undefined}>{inner}</button>
  );
};

const Cta = ({ item, children, className }) =>
  item?.to ? (
    <Link to={item.to} className={className}>{children}</Link>
  ) : (
    <button type="button" onClick={item?.onClick || (() => scrollToId(item?.scrollTo))} className={className}>{children}</button>
  );

export default function DashboardKit({ title, scope, actions = [], alert, services = [], promo, balance, activeValue, children }) {
  const [balanceVisible, setBalanceVisible] = useState(false);
  const main = actions.filter(Boolean).slice(0, 4);
  const seenLabels = new Set(main.map(itemKey));
  const seenDests = new Set(main.map(itemDest).filter(Boolean));
  const grid = services
    .filter(Boolean)
    .filter((item) => {
      const label = itemKey(item);
      const dest = itemDest(item);
      if (seenLabels.has(label)) return false;
      // Same scroll target / route as an action (or an earlier service) is
      // the same destination shown twice — keep only the first.
      if (dest && seenDests.has(dest)) return false;
      seenLabels.add(label);
      if (dest) seenDests.add(dest);
      return true;
    })
    .slice(0, 12);
  const isActive = (item) =>
    activeValue != null &&
    (item.value === activeValue ||
      (typeof item.to === 'string' && item.to.includes(`tab=${activeValue}`)));
  // Overview only: on any other navigation tab the navy hero/kit must not
  // repeat above that tab's own content. Dashboards without tabs pass no
  // activeValue and always show it.
  if (activeValue != null && activeValue !== 'overview') return null;
  if (!main.length && !grid.length && !balance) return null;
  return (
    <section aria-label={`${title || 'Dashboard'} quick actions`} className="mb-4 rounded-3xl bg-emerald-50 p-4 text-slate-900 shadow-sm ring-1 ring-emerald-100">
      <div className="rounded-3xl bg-gradient-to-r from-slate-900 via-blue-950 to-blue-950 p-5 text-white shadow-xl ring-1 ring-blue-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <strong className="text-xl font-extrabold tracking-tight text-white">{title}</strong>
          {scope ? <span className="text-sm font-medium text-emerald-300">{scope}</span> : null}
        </div>

      {balance && (
        <div className="mt-3 flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-amber-300">{balance.label}</p>
            <button
              type="button"
              onClick={() => setBalanceVisible((v) => !v)}
              className="mt-0.5 inline-flex min-h-11 items-center gap-2 rounded-lg text-2xl font-extrabold text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
              aria-label={balanceVisible ? `Hide ${balance.label}` : `Show ${balance.label}`}
              aria-pressed={balanceVisible}
            >
              <span data-testid={balance.testId}>{balanceVisible ? balance.value : '*****'}</span>
              {balanceVisible ? <FaEyeSlash aria-hidden="true" className="text-base text-emerald-300" /> : <FaEye aria-hidden="true" className="text-base text-emerald-300" />}
            </button>
            {balance.detail ? <p className="text-xs font-medium text-emerald-100">{balance.detail}</p> : null}
          </div>
          {children}
        </div>
      )}
      {!balance && children ? <div className="mt-3">{children}</div> : null}
      </div>

      {main.length > 0 && (
        <div className="mt-4 grid grid-cols-4 gap-3 text-center">
          {main.map((item) => <Action key={item.label} item={item} circular active={isActive(item)} />)}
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
          {grid.map((item) => <Action key={item.label} item={item} active={isActive(item)} />)}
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
