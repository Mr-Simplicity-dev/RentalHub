import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import api from '../../services/api';
import { Link, useNavigate } from 'react-router-dom';
import { registerDashboardSearchItems } from './dashboardSearchIndex';
import {
  FaBalanceScale, FaBroadcastTower, FaBroom, FaBuilding, FaCalculator,
  FaCalendarAlt, FaChartLine, FaCheckCircle, FaClipboardCheck,
  FaClipboardList, FaCog, FaDownload, FaEnvelope, FaExchangeAlt, FaFileAlt, FaFileContract,
  FaExclamationTriangle, FaEye, FaEyeSlash, FaGavel, FaHeadset, FaHistory,
  FaHome, FaIdCard, FaLock, FaMapMarkerAlt, FaMoneyBillWave, FaPhone,
  FaReceipt, FaSearch, FaSprayCan, FaStar, FaSyncAlt, FaThLarge,
  FaChevronRight, FaTimes, FaToggleOn, FaTools, FaTruck, FaUserPlus, FaUserTie, FaUsers, FaWallet,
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
 * activity: { title, items: [{ type?, title, detail?, date? }], viewAll? }
 *   recent-activity list beside the chart; hidden when items empty.
 * dateLine: string override, or false to hide; default is today's date.
 * Only the overview/status area is navy. Everything below it keeps the
 * original existing Amana RentalHub colours/design: mint card, blue actions,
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
// Card clicks open details in a modal — never scroll the page. Items with
// a route (to) go to that details page and items with onClick keep their
// own handler; scrollTo items and plain stat cards open this modal, which
// shows the card's real value/detail, any filtered detail rows the
// dashboard passed (item.details), or the target section's own content.
const DetailContext = createContext(null);
const useOpenDetail = () => useContext(DetailContext);

const sectionHtml = (id) => {
  if (!id || typeof document === 'undefined') return '';
  const el = document.getElementById(id);
  if (!el) return '';
  const clone = el.cloneNode(true);
  clone.querySelectorAll('script,style,iframe').forEach((n) => n.remove());
  clone.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
  clone.querySelectorAll('button,input,select,textarea,a').forEach((n) => {
    n.setAttribute('disabled', 'true');
    n.removeAttribute('href');
  });
  return clone.innerHTML;
};

const DetailModal = ({ item, onClose }) => {
  const closeRef = useRef(null);
  useEffect(() => {
    if (!item) return undefined;
    closeRef.current?.focus();
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [item, onClose]);
  if (!item) return null;
  const rows = item.details?.rows || [];
  const html = rows.length ? '' : sectionHtml(item.scrollTo);
  const Icon = item.icon || dashboardIconFor(item.label);
  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center bg-blue-950/60 p-0 sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-label={`${item.label} details`} onClick={onClose}>
      <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="sticky top-0 z-10 flex items-start gap-3 border-b border-slate-100 bg-white px-5 py-4">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-blue-50 text-lg text-blue-700"><Icon aria-hidden="true" /></span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-lg font-extrabold text-blue-950">{item.details?.title || item.label}</span>
            {(item.description || item.detail) ? <span className="block text-sm text-slate-500">{item.description || item.detail}</span> : null}
          </span>
          {(item.value != null && item.value !== '') ? <span className="shrink-0 text-2xl font-extrabold text-blue-950">{item.value}</span> : null}
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close details" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100 hover:text-blue-950 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-900"><FaTimes aria-hidden="true" /></button>
        </div>
        <div className="px-5 py-4">
          {rows.length ? (
            <ul className="divide-y divide-slate-100">
              {rows.map((row, i) => (
                <li key={row.id || i} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-blue-950">{row.title}</span>
                    {row.subtitle ? <span className="block truncate text-[13px] text-slate-500">{row.subtitle}</span> : null}
                  </span>
                  {row.meta ? <span className="shrink-0 text-sm font-semibold text-slate-600">{row.meta}</span> : null}
                  {row.badge ? <span className="shrink-0 rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-semibold capitalize text-emerald-700">{row.badge}</span> : null}
                </li>
              ))}
            </ul>
          ) : html ? (
            <div className="overflow-x-auto [&_table]:min-w-full" dangerouslySetInnerHTML={{ __html: html }} />
          ) : (
            <p className="py-8 text-center text-sm text-slate-500">{item.details?.empty || 'No records yet.'}</p>
          )}
        </div>
      </div>
    </div>
  );
};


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
const Badge = ({ value, className = '', showZero = false }) => {
  if (value == null || value === '' || (!showZero && (value === 0 || value === '0'))) return null;
  return (
    <span className={`inline-flex min-w-6 shrink-0 items-center justify-center rounded-full bg-amber-400 px-2 py-0.5 text-[11px] font-extrabold leading-4 text-blue-950 ${className}`}>
      {value}
    </span>
  );
};

const Action = ({ item, active, index = 0 }) => {
  const openDetail = useOpenDetail();
  const Icon = item.icon || dashboardIconFor(item.label);
  const inner = (
    <span className={`flex min-h-[4.5rem] items-center gap-3 rounded-2xl bg-white px-4 py-3 text-left shadow-sm ring-1 transition hover:shadow ${active ? 'ring-2 ring-blue-900' : 'ring-slate-200'}`}>
      <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-lg ${SERVICE_TINTS[index % 4]}`}><Icon aria-hidden="true" /></span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-bold text-blue-950">{item.label}</span>
        {(item.description || item.detail) ? <span className="mt-0.5 block text-xs leading-snug text-slate-500 [display:-webkit-box] [-webkit-box-orient:vertical] [-webkit-line-clamp:2] overflow-hidden">{item.description || item.detail}</span> : null}
      </span>
      <Badge value={item.badge ?? 0} showZero />
      <FaChevronRight aria-hidden="true" className="shrink-0 text-xs text-slate-400" />
    </span>
  );
  const cls = 'group min-h-11 w-full text-center focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 rounded-2xl';
  return item.to ? (
    <Link to={item.to} className={cls} aria-label={item.label} aria-current={active ? 'page' : undefined}>{inner}</Link>
  ) : (
    <button type="button" onClick={item.onClick || (() => openDetail?.(item))} className={cls} aria-label={item.label} aria-current={active ? 'page' : undefined}>{inner}</button>
  );
};

const Cta = ({ item, children, className }) => {
  const openDetail = useOpenDetail();
  return item?.to ? (
    <Link to={item.to} className={className} data-testid={item.testId}>{children}</Link>
  ) : (
    <button type="button" data-testid={item?.testId} onClick={item?.onClick || (() => openDetail?.({ ...item, label: item?.label || item?.title || children }))} className={className}>{children}</button>
  );
};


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
  const openDetail = useOpenDetail();
  const Icon = item.icon || dashboardIconFor(item.label);
  const cls = `inline-flex min-h-10 items-center gap-1.5 rounded-full px-4 text-[13px] font-extrabold shadow transition focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
    primary ? 'bg-amber-400 text-blue-950 hover:bg-amber-300' : 'border border-white/35 bg-white/10 text-white hover:bg-white/20'
  } ${active ? 'ring-2 ring-amber-300' : ''}`;
  const inner = (<><Icon aria-hidden="true" />{item.label}<Badge value={item.badge} /></>);
  return item.to ? (
    <Link to={item.to} className={cls} aria-label={item.label} aria-current={active ? 'page' : undefined}>{inner}</Link>
  ) : (
    <button type="button" onClick={item.onClick || (() => openDetail?.(item))} className={cls} aria-label={item.label} aria-current={active ? 'page' : undefined}>{inner}</button>
  );
};

const StatCard = ({ item, index }) => {
  const openDetail = useOpenDetail();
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
  const cls = 'flex min-h-[5rem] w-full items-center gap-3 rounded-2xl bg-white px-4 py-2.5 text-left shadow-sm ring-1 ring-slate-200 transition hover:-translate-y-0.5 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-900';
  if (item.to) return <Link to={item.to} className={cls} aria-label={item.label}>{inner}</Link>;
  return <button type="button" onClick={item.onClick || (() => openDetail?.(item))} className={cls} aria-label={`${item.label} details`}>{inner}</button>;
};

const ChartPanel = ({ chart }) => {
  const all = (chart?.data || []).filter((d) => d && Number.isFinite(Number(d.value)));
  const [months, setMonths] = useState(12);
  if (!all.length) return null;
  // Monthly series get the period selector; category/series charts show
  // every real row they were given, with their own subtitle.
  const isMonthly = !chart.kind || chart.kind === 'monthly';
  const data = isMonthly ? all.slice(-months) : all;
  const max = Math.max(...data.map((d) => Number(d.value)), 1);
  const fmt = chart.formatValue || ((v) => Number(v).toLocaleString('en-NG'));
  const compact = (v) => {
    const n = Number(v);
    const s = Math.abs(n) >= 1e6 ? `${(n/1e6).toFixed(n%1e6?1:0)}m` : Math.abs(n) >= 1e3 ? `${Math.round(n/1e3)}k` : `${Math.round(n)}`;
    return chart.currency ? `₦${s}` : s;
  };
  // % change: second half of shown period vs first half (real data only)
  const half = Math.floor(data.length / 2) || 1;
  const prev = data.slice(0, half).reduce((s,d)=>s+Number(d.value),0);
  const curr = data.slice(half).reduce((s,d)=>s+Number(d.value),0);
  const pct = prev > 0 ? ((curr - prev) / prev) * 100 : null;
  const w = 640; const h = 190; const padL = 52; const padR = 16; const padT = 26;
  const pts = data.map((d,i)=>[padL + (data.length===1 ? (w-padL-padR)/2 : i*(w-padL-padR)/(data.length-1)), padT + (1 - Number(d.value)/max) * (h-padT-8)]);
  const smooth = pts.map((p,i)=>{
    if (!i) return `M ${p[0]} ${p[1]}`;
    const [x0,y0]=pts[i-1]; const dx=(p[0]-x0)/3;
    return `C ${x0+dx} ${y0}, ${p[0]-dx} ${p[1]}, ${p[0]} ${p[1]}`;
  }).join(' ');
  const shortMonth = (l) => isMonthly
    ? String(l||'').split(' ')[0].slice(0,3)
    : (String(l||'').length > 14 ? `${String(l).slice(0, 13)}…` : String(l||''));
  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-[15px] font-extrabold text-blue-950">{chart.title}</h3>
          <p className="mt-0.5 text-xs font-medium text-slate-500">{chart.subtitle || (isMonthly ? `Last ${months} months` : '')}</p>
        </div>
        {isMonthly && (<select aria-label="Chart period" value={months} onChange={(e)=>setMonths(Number(e.target.value))}
          className="min-h-9 rounded-lg bg-white px-2 text-xs font-bold text-slate-600 ring-1 ring-slate-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600">
          <option value={12}>Last 12 months</option>
          <option value={6}>Last 6 months</option>
          <option value={3}>Last 3 months</option>
        </select>)}
      </div>
      {isMonthly && pct !== null && (
        <span className={`mt-2 inline-flex rounded-full px-2 py-0.5 text-[11px] font-extrabold ${pct>=0?'bg-teal-50 text-teal-700':'bg-red-50 text-red-600'}`}>
          {pct>=0?'+':''}{pct.toFixed(1)}% vs last period
        </span>
      )}
      <svg viewBox={`0 0 ${w} ${h + 30}`} className="mt-1 w-full" role="img" aria-label={`${chart.title}: ${data.map((d) => `${d.label} ${fmt(d.value)}`).join(', ')}`}>
        <defs>
          <linearGradient id="revenueTeal" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#14b8a6" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#14b8a6" stopOpacity="0.04" />
          </linearGradient>
        </defs>
        {[0,0.25,0.5,0.75,1].map((f)=>{const y=padT+(1-f)*(h-padT-8);return(<g key={f}><line x1={padL} x2={w-padR} y1={y} y2={y} stroke="#eef2f7" /><text x={padL-8} y={y+4} textAnchor="end" fontSize="11" fill="#94a3b8">{compact(max*f)}</text></g>);})}
        <path d={`${smooth} L ${pts[pts.length-1][0]} ${h} L ${pts[0][0]} ${h} Z`} fill="url(#revenueTeal)" />
        <path d={smooth} fill="none" stroke="#0d9488" strokeWidth="2.5" strokeLinecap="round" />
        {pts.map((p,i)=>(<g key={i}><circle cx={p[0]} cy={p[1]} r={i===pts.length-1?5:3.5} fill="#fff" stroke="#0d9488" strokeWidth="2.5" /><text x={p[0]} y={h+20} textAnchor="middle" fontSize="11" fill="#64748b">{shortMonth(data[i].label)}</text></g>))}
      </svg>
    </div>
  );
};

const ACTIVITY_TYPES = {
  lease: [FaFileContract, 'bg-emerald-100 text-emerald-600'],
  agreement: [FaFileContract, 'bg-emerald-100 text-emerald-600'],
  application: [FaFileAlt, 'bg-blue-100 text-blue-600'],
  maintenance: [FaTools, 'bg-amber-100 text-amber-600'],
  damage_report: [FaTools, 'bg-amber-100 text-amber-600'],
  support_ticket: [FaHeadset, 'bg-amber-100 text-amber-600'],
  payment: [FaMoneyBillWave, 'bg-teal-100 text-teal-600'],
  unlock: [FaMoneyBillWave, 'bg-teal-100 text-teal-600'],
  user: [FaUserPlus, 'bg-sky-100 text-sky-600'],
  property: [FaHome, 'bg-emerald-100 text-emerald-600'],
  dispute: [FaBalanceScale, 'bg-rose-100 text-rose-600'],
  message: [FaEnvelope, 'bg-blue-100 text-blue-600'],
  verification: [FaCheckCircle, 'bg-emerald-100 text-emerald-600'],
};
const activityType = (item) => {
  const key = String(item.type || '').toLowerCase();
  if (ACTIVITY_TYPES[key]) return ACTIVITY_TYPES[key];
  const text = `${item.title || ''} ${item.detail || ''}`.toLowerCase();
  if (/lease|agreement|move.?in/.test(text)) return ACTIVITY_TYPES.lease;
  if (/application|applied/.test(text)) return ACTIVITY_TYPES.application;
  if (/maintenance|repair|damage/.test(text)) return ACTIVITY_TYPES.maintenance;
  if (/payment|paid|rent received/.test(text)) return ACTIVITY_TYPES.payment;
  if (/user|registered|joined|tenant|landlord/.test(text)) return ACTIVITY_TYPES.user;
  if (/property|listing/.test(text)) return ACTIVITY_TYPES.property;
  return [FaCheckCircle, 'bg-emerald-100 text-emerald-600'];
};
const timeAgo = (item) => {
  if (item.time && !item.date && !item.created_at && !item.activity_date) return item.time;
  const raw = item.date || item.created_at || item.activity_date || item.time;
  const then = raw ? new Date(raw).getTime() : NaN;
  if (!Number.isFinite(then)) return item.time || '';
  const mins = Math.max(0, Math.floor((Date.now() - then) / 60000));
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(then).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};
const isMeaningfulActivity = (i) => i?.title && !/api[ _-]?(request|call)|http|\b(GET|POST|PUT|DELETE) \//i.test(`${i.title} ${i.detail || ''}`);

const ActivityPanel = ({ activity }) => {
  const items = (activity?.items || []).filter(isMeaningfulActivity).slice(0, 4);
  return (
    <div className="tour-recent-activity rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-base font-extrabold text-blue-950">{activity.title || 'Recent Activity'}</h3>
        {activity.viewAll && (activity.viewAll.to || activity.viewAll.onClick || activity.viewAll.scrollTo || activity.viewAll.details) && (
          <Cta item={activity.viewAll} className="inline-flex min-h-11 items-center rounded-lg px-1 text-sm font-bold text-blue-700 transition hover:text-blue-950 hover:underline underline-offset-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-900">
            {activity.viewAll.label || 'View all'}
          </Cta>
        )}
      </div>
      {items.length ? (
        <ul className="mt-1">
          {items.map((item, i) => {
            const [Icon, tint] = activityType(item);
            return (
              <li key={`${item.title}-${i}`} className="flex items-center gap-3 py-3">
                <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${tint}`} aria-hidden="true">
                  <Icon className="text-base" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold text-blue-950">{item.title}</span>
                  {item.detail ? <span className="block truncate text-[13px] text-slate-500">{item.detail}</span> : null}
                </span>
                {timeAgo(item) ? <span className="shrink-0 text-xs font-medium text-slate-400">{timeAgo(item)}</span> : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="py-8 text-center text-sm text-slate-500">No recent activity yet.</p>
      )}
    </div>
  );
};

export default function DashboardKit({ title, subtitle, scope, dateLine, actions = [], heroActions, heroStats, statCards = [], chart, activity, alert, services = [], servicesTitle = 'Services', servicesViewAll, promo, balance, activeValue, children }) {
  const [balanceVisible, setBalanceVisible] = useState(false);
  const [alertDismissed, setAlertDismissed] = useState(false);
  const [visibleCards, setVisibleCards] = useState(8);
  const [visibleGrid, setVisibleGrid] = useState(8);
  const [detailItem, setDetailItem] = useState(null);
  const navigate = useNavigate();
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
  const cardLabels = new Set(statCards.filter(Boolean).map(itemKey));
  const grid = [...overflowActions, ...services.filter(Boolean)]
    .filter((item) => {
      const label = itemKey(item);
      if (cardLabels.has(label)) return false;
      const dest = itemDest(item);
      if (seenLabels.has(label)) return false;
      // Same scroll target / route as a button (or an earlier service) is
      // the same destination shown twice — keep only the first.
      if (dest && seenDests.has(dest)) return false;
      seenLabels.add(label);
      if (dest) seenDests.add(dest);
      return true;
    });
  // Stats right: explicit heroStats, else only real counts already carried
  // by this dashboard's actions/services (badge or numeric detail).
  const derivedStats = [...allActions, ...services.filter(Boolean)]
    .filter((item, i, arr) => arr.findIndex((x) => itemKey(x) === itemKey(item)) === i)
    .map((item) => {
      if (item.badge != null && item.badge !== '') return { label: item.label, value: item.badge, detail: item.detail };
      const numeric = String(item.detail || '').match(/^([\d,]+)\s*(.*)$/);
      if (numeric) return { label: item.label, value: numeric[1], detail: numeric[2] || undefined };
      return null;
    })
    .filter(Boolean)
    .slice(0, 4);
  // Explicit heroStats are the dashboard's chosen hero figures (Super Admin
  // standard) and always show; only derived stats are deduped vs cards.
  const normStat = (v) => String(v || '').toLowerCase().replace(/^total /, '').trim();
  const explicitStats = (heroStats?.filter((s) => s && s.value != null && s.value !== '') || [])
    .filter((s) => !statCards.some((c) => c && normStat(c.label) === normStat(s.label) && String(c.value) === String(s.value)));
  const statsRight = (explicitStats.length
    ? explicitStats
    : derivedStats.filter((s) => {
      const norm = (v) => String(v || '').toLowerCase().replace(/^total /, '').trim();
      return !statCards.some((c) => norm(c.label) === norm(s.label));
    })
  ).slice(0, 3);
  // Cards section: two lines (8 cards at xl) first, More unveils the rest.
  const allCards = statCards.filter(Boolean).map((c) => ({ ...c, value: c.value == null || c.value === '' || c.value === '-' ? '0' : c.value })); // ALL cards restored, no cap
  const cards = allCards.slice(0, visibleCards);
  const hasMoreCards = allCards.length > 8;
  const hasChart = (chart?.data || []).some((d) => d && Number.isFinite(Number(d.value)));
  const [fetchedActivity, setFetchedActivity] = useState(null);
  useEffect(() => {
    if (activity !== undefined) return undefined;
    let alive = true;
    api.get('/dashboard/recent-activity')
      .then((res) => { if (alive && res.data?.success) setFetchedActivity({ title: 'Recent Activity', items: res.data.data || [] }); })
      .catch(() => {});
    return () => { alive = false; };
  }, [activity]);
  const effectiveActivity = activity !== undefined ? activity : fetchedActivity;
  const hasActivity = activity !== undefined ? Boolean(activity) : Boolean(effectiveActivity?.items?.length);
  // Index every card/action/section of THIS dashboard for the header
  // search (including cards hidden behind "More"), so typing a card
  // label finds it and clicking the result opens its details.
  useEffect(() => {
    if (activeValue != null && activeValue !== 'overview') return undefined;
    const openItem = (item) => () => {
      if (item?.onClick) item.onClick();
      else if (item?.to) navigate(item.to);
      else setDetailItem(item);
    };
    const toEntry = (item, type) => item && (item.label || item.title) ? {
      type,
      id: `${type}-${String(item.label || item.title).toLowerCase()}`,
      title: item.label || item.title,
      subtitle: [item.value, item.detail || item.description].filter((v) => v != null && v !== '').join(' · ') || 'Open details',
      detail: [item.detail, item.description, item.details?.title].filter(Boolean).join(' '),
      open: openItem(item),
    } : null;
    const entries = [
      ...allCards.map((item) => toEntry(item, 'card')),
      ...grid.map((item) => toEntry(item, 'card')),
      ...buttons.map((item) => toEntry(item, 'card')),
      ...statsRight.map((stat) => toEntry({ ...stat, details: { title: stat.label, empty: 'No records yet.' } }, 'card')),
      balance ? toEntry({ label: balance.label, value: balance.value, detail: balance.detail }, 'card') : null,
      alert && !alertDismissed ? toEntry({ label: alert.title || 'Alert', detail: alert.body || alert.message, to: alert.to, onClick: alert.onClick, scrollTo: alert.scrollTo, details: alert.details }, 'section') : null,
      promo ? toEntry({ label: promo.title, detail: promo.body, to: promo.cta?.to, onClick: promo.cta?.onClick, scrollTo: promo.cta?.scrollTo }, 'section') : null,
      chart?.title ? toEntry({ label: chart.title, detail: chart.subtitle, details: { title: chart.title, rows: (chart.data || []).map((d) => ({ title: d.label, meta: String(d.value ?? '') })) } }, 'section') : null,
      effectiveActivity?.title ? toEntry({ label: effectiveActivity.title, detail: 'Recent activity in this dashboard', to: effectiveActivity.viewAll?.to, onClick: effectiveActivity.viewAll?.onClick, scrollTo: effectiveActivity.viewAll?.scrollTo, details: effectiveActivity.viewAll?.details || { title: effectiveActivity.title, rows: (effectiveActivity.items || []).map((i) => ({ title: i.title, subtitle: i.detail || '' })) } }, 'section') : null,
      servicesTitle ? toEntry({ label: servicesTitle, detail: 'Services in this dashboard', details: { title: servicesTitle, rows: grid.map((g) => ({ title: g.label, subtitle: g.detail || g.description || '' })) } }, 'section') : null,
    ].filter(Boolean);
    return registerDashboardSearchItems(entries);
  });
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
    <DetailContext.Provider value={setDetailItem}>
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
        <>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {cards.map((item, i) => <StatCard key={`${item.label}-${i}`} item={item} index={i} />)}
          </div>
          {hasMoreCards && (
            <div className="mt-3 flex justify-center">
              <button type="button" onClick={() => setVisibleCards((v) => (v >= allCards.length ? 8 : Math.min(v + 8, allCards.length)))} aria-expanded={visibleCards > 8} className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full border border-blue-900/20 bg-white px-6 text-sm font-extrabold text-blue-950 shadow-sm transition hover:bg-blue-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-900">
                {visibleCards >= allCards.length ? 'Show less' : `More (${allCards.length - visibleCards} more cards)`} <span aria-hidden="true">{visibleCards >= allCards.length ? '↑' : '↓'}</span>
              </button>
            </div>
          )}
        </>
      )}

      {(hasChart || hasActivity) && (
        <div className={`mt-3 grid grid-cols-1 gap-3 ${hasChart && hasActivity ? 'xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]' : ''}`}>
          {hasChart && <ChartPanel chart={chart} />}
          {hasActivity && <ActivityPanel activity={effectiveActivity} />}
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
          {(alert.to || alert.onClick || alert.scrollTo || alert.details) && (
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

      {grid.length > 0 && (activeValue == null || activeValue === 'overview') && (
        <>
          <div className="mb-3 mt-6 flex items-center justify-between gap-3">
            <h3 className="text-lg font-extrabold text-blue-950">{servicesTitle}</h3>
            {servicesViewAll && (servicesViewAll.to || servicesViewAll.onClick || servicesViewAll.scrollTo || servicesViewAll.details) && (
              <Cta item={servicesViewAll} className="inline-flex min-h-11 items-center gap-1 rounded-lg px-1 text-sm font-bold text-blue-800 transition hover:text-blue-950 hover:underline underline-offset-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-900">
                {servicesViewAll.label || 'View All'} <span aria-hidden="true">→</span>
              </Cta>
            )}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {grid.slice(0, visibleGrid).map((item, i) => <Action key={item.label} item={item} index={i} active={isActive(item)} />)}
          </div>
          {grid.length > 8 && (
            <div className="mt-3 flex justify-center">
              <button type="button" onClick={() => setVisibleGrid((v) => (v >= grid.length ? 8 : Math.min(v + 8, grid.length)))} aria-expanded={visibleGrid > 8} className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full border border-blue-900/20 bg-white px-6 text-sm font-extrabold text-blue-950 shadow-sm transition hover:bg-blue-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-900">
                {visibleGrid >= grid.length ? 'Show less' : `More (${grid.length - visibleGrid} more cards)`} <span aria-hidden="true">{visibleGrid >= grid.length ? '↑' : '↓'}</span>
              </button>
            </div>
          )}
        </>
      )}

      {promo?.title && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-3xl bg-gradient-to-r from-[#041a3d] via-[#06265c] to-emerald-900 px-5 py-4 text-white">
          <div className="min-w-0">
            <p className="font-bold text-amber-300">{promo.title}</p>
            {promo.body ? <p className="mt-0.5 text-sm text-blue-100">{promo.body}</p> : null}
          </div>
          {(promo.to || promo.onClick || promo.scrollTo || promo.details) && (
            <Cta item={promo} className="inline-flex min-h-11 shrink-0 items-center rounded-full bg-amber-400 px-5 text-sm font-bold text-blue-950 transition hover:bg-amber-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-200">
              {promo.cta || 'Open'}
            </Cta>
          )}
        </div>
      )}
    </section>
    <DetailModal item={detailItem} onClose={() => setDetailItem(null)} />
    </DetailContext.Provider>
  );
}
