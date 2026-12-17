import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  FaBalanceScale, FaBroadcastTower, FaBroom, FaBuilding, FaCalculator,
  FaCalendarAlt, FaChartLine, FaCheckCircle, FaClipboardCheck,
  FaClipboardList, FaCog, FaDownload, FaEnvelope, FaExchangeAlt,
  FaExclamationTriangle, FaEye, FaEyeSlash, FaGavel, FaHeadset, FaHistory,
  FaHome, FaIdCard, FaLock, FaMapMarkerAlt, FaMoneyBillWave, FaPhone,
  FaReceipt, FaSearch, FaSprayCan, FaStar, FaSyncAlt, FaThLarge,
  FaChevronRight, FaToggleOn, FaTools, FaTruck, FaUserTie, FaUsers, FaWallet,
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

const CIRCLE_COLORS = ['bg-blue-600','bg-emerald-600','bg-amber-500','bg-sky-600'];
const SERVICE_TINTS = ['bg-emerald-50 text-emerald-700','bg-blue-50 text-blue-700','bg-amber-50 text-amber-700','bg-sky-50 text-sky-700'];
const Action = ({ item, circular, active, index = 0 }) => {
  const Icon = item.icon || dashboardIconFor(item.label);
  const inner = circular ? (
    <>
      <span className={`mx-auto flex h-[4.5rem] w-[4.5rem] items-center justify-center rounded-full text-2xl text-white shadow-lg ring-4 ring-white/10 transition group-hover:scale-105 ${CIRCLE_COLORS[index % 4]} ${active ? 'ring-amber-300' : ''}`}>
        <Icon aria-hidden="true" />
      </span>
      <span className="mt-2 block text-sm font-bold text-white">{item.label}</span>
      {(item.detail || item.value) ? <span className="block text-xs text-blue-100">{item.detail || item.value}</span> : null}
    </>
  ) : (
    <span className={`flex min-h-[4.5rem] items-center gap-3 rounded-2xl bg-white px-4 py-3 text-left shadow-sm ring-1 transition hover:shadow ${active ? 'ring-2 ring-blue-900' : 'ring-slate-200'}`}>
      <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-lg ${SERVICE_TINTS[index % 4]}`}><Icon aria-hidden="true" /></span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-bold text-blue-950">{item.label}</span>
        {(item.description || item.detail) ? <span className="block truncate text-xs text-slate-500">{item.description || item.detail}</span> : null}
      </span>
      <FaChevronRight aria-hidden="true" className="shrink-0 text-xs text-slate-400" />
    </span>
  );
  const cls = 'group min-h-11 w-full text-center focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 rounded-2xl';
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

export default function DashboardKit({ title, subtitle, scope, actions = [], alert, services = [], promo, balance, activeValue, children }) {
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
    <section aria-label={`${title || 'Dashboard'} quick actions`} className="mb-6 text-slate-900">
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#041a3d] via-[#06265c] to-[#0a2a5e] p-6 text-white shadow-xl ring-1 ring-blue-950 sm:p-8">
        <div className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full border border-amber-300/20" aria-hidden="true" />
        <div className="pointer-events-none absolute -right-8 -top-12 h-72 w-72 rounded-full border border-blue-300/10" aria-hidden="true" />
        <div className="relative grid items-center gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <div>
            {scope ? <span className="inline-flex items-center gap-2 rounded-full border border-amber-300/60 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.14em] text-amber-300"><span className="h-1.5 w-1.5 rounded-full bg-amber-300" />{scope}</span> : null}
            <h2 className="mt-3 text-3xl font-extrabold tracking-tight text-white sm:text-4xl">{title}</h2>
            {subtitle ? <p className="mt-2 max-w-xl text-sm text-blue-100 sm:text-base">{subtitle}</p> : null}
            {balance && (
              <div className="mt-6">
                <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-blue-200">{balance.label}</p>
                <button type="button" onClick={() => setBalanceVisible((v) => !v)} className="mt-1 inline-flex min-h-11 items-center gap-3 rounded-lg text-4xl font-extrabold text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300" aria-label={balanceVisible ? `Hide ${balance.label}` : `Show ${balance.label}`} aria-pressed={balanceVisible}>
                  <span data-testid={balance.testId}>{balanceVisible ? balance.value : '*****'}</span>
                  {balanceVisible ? <FaEyeSlash aria-hidden="true" className="text-lg text-blue-200" /> : <FaEye aria-hidden="true" className="text-lg text-blue-200" />}
                </button>
                {balance.detail ? <p className="mt-1 text-sm font-medium text-emerald-300">{balance.detail}</p> : null}
              </div>
            )}
            {children ? <div className="mt-4">{children}</div> : null}
          </div>
          {main.length > 0 && (
            <div className="grid grid-cols-4 gap-3 text-center max-sm:grid-cols-2 max-sm:gap-5">
              {main.map((item, i) => <Action key={item.label} item={item} circular index={i} active={isActive(item)} />)}
            </div>
          )}
        </div>
      </div>

      {alert?.message && (
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-600"><FaExclamationTriangle aria-hidden="true" /></span>
          <span className="min-w-0 flex-1 font-semibold text-blue-950">{alert.message}</span>
          <Cta item={alert} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#0a2a5e] px-6 font-bold text-white transition hover:bg-[#06265c] focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-900">
            GO <span aria-hidden="true">→</span>
          </Cta>
        </div>
      )}

      {grid.length > 0 && (
        <>
          <h3 className="mb-3 mt-6 text-lg font-extrabold text-blue-950">Services</h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {grid.map((item, i) => <Action key={item.label} item={item} index={i} active={isActive(item)} />)}
          </div>
        </>
      )}

      {promo?.title && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-3xl bg-gradient-to-r from-[#041a3d] via-[#06265c] to-emerald-900 px-5 py-4 text-white">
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
