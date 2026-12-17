import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  FaBalanceScale, FaBroadcastTower, FaBroom, FaBuilding, FaCalculator,
  FaCalendarAlt, FaChartLine, FaCheckCircle, FaClipboardCheck,
  FaClipboardList, FaCog, FaDownload, FaEnvelope, FaExchangeAlt,
  FaExclamationTriangle, FaEye, FaEyeSlash, FaGavel, FaHeadset, FaHistory,
  FaHome, FaIdCard, FaLock, FaMapMarkerAlt, FaMoneyBillWave, FaPhone,
  FaReceipt, FaSearch, FaSprayCan, FaStar, FaSyncAlt, FaThLarge,
  FaChevronRight, FaTimes, FaToggleOn, FaTools, FaTruck, FaUserTie, FaUsers, FaWallet,
} from 'react-icons/fa';

/**
 * DashboardKit — the single integrated web role-dashboard header, in the
 * approved mockup layout: navy hero with a date line, greeting/title,
 * subtitle and pill action buttons on the left; real stats on the right
 * over a CSS/SVG building-skyline silhouette (no external image); then
 * up to four stat cards, an optional chart + recent-activity row, one
 * amber GO alert, and one icon service grid. Hide/show balance where
 * earnings exist (balance / children stay in the hero's left column).
 *
 * heroActions: pill buttons under the subtitle (default: first two
 *   actions; any remaining actions move into the service grid so no
 *   destination is lost or shown twice).
 * heroStats: [{ label, value, detail? }] shown right in the hero. When
 *   omitted, derived only from existing action/service badges or
 *   numeric details — never invented; empty means graphic only.
 * statCards: [{ label, value, detail?, icon?, to | onClick | scrollTo }]
 *   up to four white cards below the hero; cards with no value hidden.
 * chart: { title, subtitle?, data: [{ label, value }], formatValue? }
 *   SVG bar chart; hidden when data has no numeric values.
 * activity: { title, items: [{ title, detail?, time? }], viewAll? }
 *   recent-activity list beside the chart; hidden when items empty.
 * dateLine: string override, or false to hide; default is today's date.
 * Only the overview/status area is navy. Everything below it keeps the
 * original existing RentalHub colours/design: mint card, blue actions,
 * green GO/accent, gold alert, navy text. No purple, no letter circles.
 *
 * actions / services: [{ label, to | onClick | scrollTo, icon?, value?,
 *   detail?, description?, badge? }] — detail is the hero-action sublabel
 *   (e.g. "12 pending"), description the service-card second line, badge a
 *   small count/label pill (0 / empty badges are hidden). icon is a
 *   react-icons component; when omitted a proper icon is chosen from the
 *   label. Services repeating an action's label/destination are dropped
 *   so nothing is shown twice.
 * balance: { label, value, detail?, testId?, cta?, breakdown? } — shown
 *   with an eye toggle; cta { label, to | onClick | scrollTo } renders the
 *   white Withdraw pill, breakdown the "View breakdown" link beside it.
 *   Dashboards with a custom balance block pass it as children instead.
 * alert: { title?, body? | message, to | onClick | scrollTo,
 *   dismissible?, onDismiss? } — yellow two-line banner, navy GO button
 *   and a dismiss (x) unless dismissible is false.
 * servicesTitle / servicesViewAll: heading text (default "Services") and
 *   an optional { label?, to | onClick | scrollTo } "View All" link.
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

const SERVICE_TINTS = ['bg-emerald-50 text-emerald-700','bg-blue-50 text-blue-700','bg-amber-50 text-amber-700','bg-sky-50 text-sky-700'];
const Badge = ({ value, className = '' }) => {
  if (value == null || value === '' || value === 0 || value === '0') return null;
  return (
    <span className={`inline-flex min-w-6 shrink-0 items-center justify-center rounded-full bg-amber-400 px-2 py-0.5 text-[11px] font-extrabold leading-4 text-blue-950 ${className}`}>
      {value}
    </span>
  );
};

const Action = ({ item, active, index = 0 }) => {
  const Icon = item.icon || dashboardIconFor(item.label);
  const inner = (
    <span className={`flex min-h-[4.5rem] items-center gap-3 rounded-2xl bg-white px-4 py-3 text-left shadow-sm ring-1 transition hover:shadow ${active ? 'ring-2 ring-blue-900' : 'ring-slate-200'}`}>
      <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-lg ${SERVICE_TINTS[index % 4]}`}><Icon aria-hidden="true" /></span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-bold text-blue-950">{item.label}</span>
        {(item.description || item.detail) ? <span className="mt-0.5 block text-xs leading-snug text-slate-500 [display:-webkit-box] [-webkit-box-orient:vertical] [-webkit-line-clamp:2] overflow-hidden">{item.description || item.detail}</span> : null}
      </span>
      <Badge value={item.badge} />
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


const todayLine = () =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());

// Building / house skyline silhouette drawn in SVG — no external image.
const BuildingGraphic = () => (
  <svg viewBox="0 0 360 220" preserveAspectRatio="xMidYMax meet" aria-hidden="true" className="pointer-events-none absolute bottom-0 right-0 h-[88%] w-full max-w-[23rem] opacity-50">
    <circle cx="306" cy="42" r="13" fill="#fbbf24" opacity="0.55" />
    <g fill="#0b3268">
      <rect x="8" y="96" width="42" height="124" rx="3" />
      <rect x="56" y="64" width="52" height="156" rx="3" />
      <rect x="238" y="52" width="56" height="168" rx="3" />
      <rect x="300" y="88" width="46" height="132" rx="3" />
    </g>
    <g fill="#fde68a" opacity="0.9">
      {[0, 1, 2, 3, 4].map((r) => [68, 86].map((x) => <rect key={`a${r}-${x}`} x={x} y={80 + r * 26} width="9" height="12" rx="1.5" opacity={r % 2 ? 0.45 : 0.95} />))}
      {[0, 1, 2, 3, 4, 5].map((r) => [252, 272].map((x) => <rect key={`b${r}-${x}`} x={x} y={68 + r * 24} width="9" height="12" rx="1.5" opacity={r % 2 ? 0.95 : 0.4} />))}
      {[0, 1, 2, 3].map((r) => <rect key={`c${r}`} x="20" y={112 + r * 26} width="9" height="12" rx="1.5" opacity={r % 2 ? 0.4 : 0.9} />)}
      {[0, 1, 2, 3].map((r) => <rect key={`d${r}`} x="316" y={104 + r * 26} width="9" height="12" rx="1.5" opacity={r % 2 ? 0.9 : 0.4} />)}
    </g>
    {/* House in front of the skyline */}
    <g>
      <path d="M118 220v-62l52-40 52 40v62z" fill="#082a57" />
      <path d="M108 162l62-50 62 50-10 10-52-42-52 42z" fill="#f59e0b" />
      <rect x="158" y="182" width="24" height="38" rx="3" fill="#10b981" />
      <rect x="130" y="176" width="16" height="16" rx="2" fill="#fde68a" />
      <rect x="194" y="176" width="16" height="16" rx="2" fill="#fde68a" opacity="0.65" />
      <circle cx="170" cy="148" r="9" fill="#fde68a" />
    </g>
    <rect x="0" y="216" width="360" height="4" fill="#f59e0b" opacity="0.55" />
  </svg>
);

const HeroButton = ({ item, primary, active }) => {
  const Icon = item.icon || dashboardIconFor(item.label);
  const cls = `inline-flex min-h-10 items-center gap-1.5 rounded-full px-4 text-[13px] font-extrabold shadow transition focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
    primary ? 'bg-amber-400 text-blue-950 hover:bg-amber-300' : 'border border-white/35 bg-white/10 text-white hover:bg-white/20'
  } ${active ? 'ring-2 ring-amber-300' : ''}`;
  const inner = (<><Icon aria-hidden="true" />{item.label}<Badge value={item.badge} /></>);
  return item.to ? (
    <Link to={item.to} className={cls} aria-label={item.label} aria-current={active ? 'page' : undefined}>{inner}</Link>
  ) : (
    <button type="button" onClick={item.onClick || (() => scrollToId(item.scrollTo))} className={cls} aria-label={item.label} aria-current={active ? 'page' : undefined}>{inner}</button>
  );
};

const StatCard = ({ item, index }) => {
  const Icon = item.icon || dashboardIconFor(item.label);
  const inner = (
    <>
      <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-lg ${SERVICE_TINTS[index % 4]}`}><Icon aria-hidden="true" /></span>
      <span className="min-w-0">
        <span className="block truncate text-xs font-bold uppercase tracking-wide text-slate-500">{item.label}</span>
        <span className="mt-0.5 block truncate text-[22px] leading-7 font-extrabold text-blue-950">{item.value}</span>
        {item.detail ? <span className="mt-0.5 block truncate text-xs font-medium text-slate-500">{item.detail}</span> : null}
      </span>
    </>
  );
  const cls = 'flex min-h-[5rem] w-full items-center gap-3 rounded-2xl bg-white px-4 py-2.5 text-left shadow-sm ring-1 ring-slate-200 transition hover:shadow focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-900';
  if (item.to) return <Link to={item.to} className={cls} aria-label={item.label}>{inner}</Link>;
  if (item.onClick || item.scrollTo) return <button type="button" onClick={item.onClick || (() => scrollToId(item.scrollTo))} className={cls} aria-label={item.label}>{inner}</button>;
  return <div className={cls}>{inner}</div>;
};

const ChartPanel = ({ chart }) => {
  const data = (chart?.data || []).filter((d) => d && Number.isFinite(Number(d.value)));
  if (!data.length) return null;
  const max = Math.max(...data.map((d) => Number(d.value)), 1);
  const fmt = chart.formatValue || ((v) => Number(v).toLocaleString('en-NG'));
  const w = 640; const h = 150; const pad = 28; const bw = (w - pad * 2) / data.length;
  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
      <h3 className="text-[15px] font-extrabold text-blue-950">{chart.title}</h3>
      {chart.subtitle ? <p className="mt-0.5 text-xs font-medium text-slate-500">{chart.subtitle}</p> : null}
      <svg viewBox={`0 0 ${w} ${h + 34}`} className="mt-2 w-full" role="img" aria-label={`${chart.title}: ${data.map((d) => `${d.label} ${fmt(d.value)}`).join(', ')}`}>
        {[0.25, 0.5, 0.75, 1].map((f) => <line key={f} x1={pad} x2={w - pad} y1={h - h * f} y2={h - h * f} stroke="#e2e8f0" strokeDasharray="3 4" />)}
        {(()=>{const pts=data.map((d,i)=>[pad+(data.length===1?(w-pad*2)/2:i*(w-pad*2)/(data.length-1)),h-Math.max((Number(d.value)/max)*(h-24),Number(d.value)>0?3:0)]);return(<><polygon points={`${pad},${h} ${pts.map(p=>p.join(',')).join(' ')} ${w-pad},${h}`} fill="#0a2a5e" opacity="0.14"/><polyline points={pts.map(p=>p.join(',')).join(' ')} fill="none" stroke="#0a2a5e" strokeWidth="2.5"/>{pts.map((p,i)=>(<g key={i}><circle cx={p[0]} cy={p[1]} r="3.5" fill="#f59e0b"/><text x={p[0]} y={p[1]-8} textAnchor="middle" fontSize="11" fontWeight="700" fill="#0a2a5e">{fmt(data[i].value)}</text><text x={p[0]} y={h+18} textAnchor="middle" fontSize="11" fill="#64748b">{data[i].label}</text></g>))}</>);})()}
        <line x1={pad} x2={w - pad} y1={h} y2={h} stroke="#cbd5e1" />
      </svg>
    </div>
  );
};

const ActivityPanel = ({ activity }) => {
  const items = (activity?.items || []).filter((i) => i?.title && !/api[ _-]?(request|call)|http|\b(GET|POST|PUT|DELETE) \//i.test(`${i.title} ${i.detail||''}`)).slice(0, 4);
  if (!items.length) return null;
  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-[15px] font-extrabold text-blue-950">{activity.title || 'Recent activity'}</h3>
        {activity.viewAll && (activity.viewAll.to || activity.viewAll.onClick || activity.viewAll.scrollTo) && (
          <Cta item={activity.viewAll} className="inline-flex min-h-11 items-center gap-1 rounded-lg px-1 text-sm font-bold text-blue-800 transition hover:text-blue-950 hover:underline underline-offset-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-900">
            {activity.viewAll.label || 'View All'} <span aria-hidden="true">→</span>
          </Cta>
        )}
      </div>
      <ul className="mt-2 divide-y divide-slate-100">
        {items.map((item, i) => (
          <li key={`${item.title}-${i}`} className="flex items-start gap-3 py-2.5">
            <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-500" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-bold text-blue-950">{item.title}</span>
              {item.detail ? <span className="block truncate text-xs text-slate-500">{item.detail}</span> : null}
            </span>
            {item.time ? <span className="shrink-0 text-xs font-medium text-slate-400">{item.time}</span> : null}
          </li>
        ))}
      </ul>
    </div>
  );
};

export default function DashboardKit({ title, subtitle, scope, dateLine, actions = [], heroActions, heroStats, statCards = [], chart, activity, alert, services = [], servicesTitle = 'Services', servicesViewAll, promo, balance, activeValue, children }) {
  const [balanceVisible, setBalanceVisible] = useState(false);
  const [alertDismissed, setAlertDismissed] = useState(false);
  const allActions = actions.filter(Boolean);
  const buttons = (heroActions?.filter(Boolean).length ? heroActions.filter(Boolean) : allActions.slice(0, 4)).slice(0, 4);
  // Actions not shown as hero buttons keep their place in the service grid.
  const buttonLabels = new Set(buttons.map(itemKey));
  const buttonDests = new Set(buttons.map(itemDest).filter(Boolean));
  const overflowActions = allActions.filter(
    (item) => !buttonLabels.has(itemKey(item)) && !(itemDest(item) && buttonDests.has(itemDest(item)))
  );
  const seenLabels = new Set(buttonLabels);
  const seenDests = new Set(buttonDests);
  const grid = [...overflowActions, ...services.filter(Boolean)]
    .filter((item) => {
      const label = itemKey(item);
      const dest = itemDest(item);
      if (seenLabels.has(label)) return false;
      // Same scroll target / route as a button (or an earlier service) is
      // the same destination shown twice — keep only the first.
      if (dest && seenDests.has(dest)) return false;
      seenLabels.add(label);
      if (dest) seenDests.add(dest);
      return true;
    })
    .slice(0, 12);
  // Stats right: explicit heroStats, else only real counts already carried
  // by this dashboard's actions/services (badge or numeric detail).
  const derivedStats = [...allActions, ...services.filter(Boolean)]
    .filter((item, i, arr) => arr.findIndex((x) => itemKey(x) === itemKey(item)) === i)
    .map((item) => {
      if (item.badge != null && item.badge !== '' && item.badge !== 0) return { label: item.label, value: item.badge, detail: item.detail };
      const numeric = String(item.detail || '').match(/^([\d,]+)\s*(.*)$/);
      if (numeric) return { label: item.label, value: numeric[1], detail: numeric[2] || undefined };
      return null;
    })
    .filter(Boolean)
    .slice(0, 4);
  const statsRight = (heroStats?.filter((s) => s && s.value != null && s.value !== '').length
    ? heroStats.filter((s) => s && s.value != null && s.value !== '')
    : derivedStats
  ).filter((s) => {
    const norm = (v) => String(v || '').toLowerCase().replace(/^total /, '').trim();
    return !statCards.some((c) => norm(c.label) === norm(s.label));
  }).slice(0, 3);
  const cards = statCards.filter((c) => c && c.value != null && c.value !== '').slice(0, 4);
  const hasChart = (chart?.data || []).some((d) => d && Number.isFinite(Number(d.value)));
  const hasActivity = (activity?.items || []).some((i) => i?.title && !/api[ _-]?(request|call)|http|\b(GET|POST|PUT|DELETE) \//i.test(`${i.title} ${i.detail || ''}`));
  const isActive = (item) =>
    activeValue != null &&
    (item.value === activeValue ||
      (typeof item.to === 'string' && item.to.includes(`tab=${activeValue}`)));
  // Overview only: on any other navigation tab the navy hero/kit must not
  // repeat above that tab's own content. Dashboards without tabs pass no
  // activeValue and always show it.
  if (activeValue != null && activeValue !== 'overview') return null;
  if (!buttons.length && !grid.length && !balance && !cards.length && !statsRight.length && !hasChart && !hasActivity) return null;
  const date = dateLine === false ? null : dateLine || todayLine();
  return (
    <section aria-label={`${title || 'Dashboard'} quick actions`} className="mb-5 text-slate-900">
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#03152e] via-[#041e42] to-[#06265c] text-white shadow-xl ring-1 ring-blue-950">
        <div className="pointer-events-none absolute -left-20 -top-28 h-72 w-72 rounded-full border border-amber-300/15" aria-hidden="true" />
        <div className="relative grid lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <div className="px-5 py-4 sm:px-6">
            {(date || scope) ? (
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-bold uppercase tracking-[0.16em] text-amber-300">
                {date ? <span className="inline-flex items-center gap-2"><FaCalendarAlt aria-hidden="true" /> {date}</span> : null}
                {scope ? <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300/50 px-2.5 py-0.5 text-[10px] tracking-[0.12em]"><span className="h-1.5 w-1.5 rounded-full bg-amber-300" />{scope}</span> : null}
              </p>
            ) : null}
            <h2 className="mt-1 text-[26px] font-extrabold leading-tight tracking-tight text-white sm:text-[28px]">{title}</h2>
            {subtitle ? <p className="mt-1 max-w-xl text-sm text-blue-100">{subtitle}</p> : null}
            {balance && (
              <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-blue-200">{balance.label}</p>
                <button type="button" onClick={() => setBalanceVisible((v) => !v)} className="inline-flex min-h-10 items-center gap-2 rounded-lg text-xl font-extrabold text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300" aria-label={balanceVisible ? `Hide ${balance.label}` : `Show ${balance.label}`} aria-pressed={balanceVisible}>
                  <span data-testid={balance.testId}>{balanceVisible ? balance.value : '*****'}</span>
                  {balanceVisible ? <FaEyeSlash aria-hidden="true" className="text-lg text-blue-200" /> : <FaEye aria-hidden="true" className="text-lg text-blue-200" />}
                </button>
                {balance.detail ? <p className="text-xs font-medium text-emerald-300">{balance.detail}</p> : null}
                {(balance.cta || balance.breakdown) && (
                  <div className="flex flex-wrap items-center gap-2">
                    {balance.cta && (
                      <Cta item={balance.cta} className="inline-flex min-h-10 items-center rounded-full bg-white px-5 text-sm font-extrabold text-blue-950 shadow transition hover:bg-amber-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300">
                        {balance.cta.label || 'Withdraw'}
                      </Cta>
                    )}
                    {balance.breakdown && (
                      <Cta item={balance.breakdown} className="inline-flex min-h-10 items-center gap-1 rounded-lg px-1 text-sm font-bold text-amber-300 underline-offset-4 transition hover:text-amber-200 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300">
                        {balance.breakdown.label || 'View breakdown'} <span aria-hidden="true">→</span>
                      </Cta>
                    )}
                  </div>
                )}
              </div>
            )}
            {children ? <div className="mt-2.5">{children}</div> : null}
            {buttons.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {buttons.map((item, i) => <HeroButton key={item.label} item={item} primary={i === 0} active={isActive(item)} />)}
              </div>
            )}
          </div>
          <div className="relative flex min-h-[8rem] flex-col justify-end overflow-hidden border-t border-white/10 lg:border-l lg:border-t-0">
            <BuildingGraphic />
            {statsRight.length > 0 && (
              <dl className="relative z-10 flex flex-wrap items-end gap-x-6 gap-y-2 px-5 py-4 sm:px-6">
                {statsRight.map((stat) => (
                  <div key={stat.label} className="min-w-[6rem]">
                    <dt className="truncate text-[11px] font-bold uppercase tracking-wide text-blue-200">{stat.label}</dt>
                    <dd className="mt-0.5 truncate text-lg font-extrabold leading-6 text-white">{stat.value}</dd>
                    {stat.detail ? <dd className="truncate text-xs font-medium text-emerald-300">{stat.detail}</dd> : null}
                  </div>
                ))}
              </dl>
            )}
          </div>
        </div>
      </div>

      {cards.length > 0 && (
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {cards.map((item, i) => <StatCard key={item.label} item={item} index={i} />)}
        </div>
      )}

      {(hasChart || hasActivity) && (
        <div className={`mt-3 grid grid-cols-1 gap-3 ${hasChart && hasActivity ? 'xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]' : ''}`}>
          {hasChart && <ChartPanel chart={chart} />}
          {hasActivity && <ActivityPanel activity={activity} />}
        </div>
      )}

      {(alert?.title || alert?.message || alert?.body) && !alertDismissed && (
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2.5 shadow-sm">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700"><FaExclamationTriangle aria-hidden="true" /></span>
          <span className="min-w-0 flex-1">
            <span className="block font-extrabold leading-snug text-blue-950">{alert.title || alert.message}</span>
            {(alert.body || (alert.title ? alert.message : null)) ? (
              <span className="mt-0.5 block text-sm leading-snug text-blue-950/80">{alert.body || alert.message}</span>
            ) : null}
          </span>
          {(alert.to || alert.onClick || alert.scrollTo) && (
            <Cta item={alert} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#0a2a5e] px-5 font-extrabold tracking-wide text-white transition hover:bg-[#06265c] focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-900">
              GO <span aria-hidden="true">→</span>
            </Cta>
          )}
          {alert.dismissible !== false && (
            <button
              type="button"
              aria-label="Dismiss alert"
              onClick={() => { setAlertDismissed(true); alert.onDismiss?.(); }}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-blue-950/70 transition hover:bg-white/60 hover:text-blue-950 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-900"
            >
              <FaTimes aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      {grid.length > 0 && activeValue == null && (
        <>
          <div className="mb-3 mt-6 flex items-center justify-between gap-3">
            <h3 className="text-lg font-extrabold text-blue-950">{servicesTitle}</h3>
            {servicesViewAll && (servicesViewAll.to || servicesViewAll.onClick || servicesViewAll.scrollTo) && (
              <Cta item={servicesViewAll} className="inline-flex min-h-11 items-center gap-1 rounded-lg px-1 text-sm font-bold text-blue-800 transition hover:text-blue-950 hover:underline underline-offset-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-900">
                {servicesViewAll.label || 'View All'} <span aria-hidden="true">→</span>
              </Cta>
            )}
          </div>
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
