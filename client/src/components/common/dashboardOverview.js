// Shared overview data helpers for admin dashboards.
// Every value comes from records the dashboard already loaded for its own
// role/scope; missing or non-numeric counts render as a real 0, never an
// invented figure.

export const toCount = (value) => {
  const n = Number(String(value ?? '').replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};

export const fmtCount = (value) => toCount(value).toLocaleString('en-NG');

export const countWhere = (rows, predicate) =>
  (Array.isArray(rows) ? rows : []).filter(predicate).length;

const norm = (value) => String(value || '').trim().toLowerCase();

// Chart of real record counts by status. `statuses` is
// [[label, [accepted status values]], ...]; every label shows, 0 included.
export const statusChart = (title, rows, getStatus, statuses, subtitle) => ({
  title,
  subtitle,
  kind: 'category',
  data: statuses.map(([label, values]) => ({
    label,
    value: countWhere(rows, (row) => values.includes(norm(getStatus(row)))),
  })),
});

// Chart from already-aggregated real rows: [{ label, value }].
export const categoryChart = (title, data, subtitle, options = {}) => ({
  title,
  subtitle,
  kind: 'category',
  ...options,
  data: (Array.isArray(data) ? data : [])
    .filter((d) => d && d.label != null && d.label !== '')
    .map((d) => ({ label: String(d.label), value: toCount(d.value) })),
});

// Chart from an existing dated series (e.g. stats.month, weekly earnings).
export const seriesChart = (title, rows, getLabel, getValue, options = {}) => ({
  title,
  kind: 'series',
  ...options,
  data: (Array.isArray(rows) ? rows : [])
    .map((row) => ({ label: String(getLabel(row) || ''), value: toCount(getValue(row)) }))
    .filter((d) => d.label),
});

// Last-12-months buckets from dated records already loaded (0 months kept).
export const monthlyChart = (title, rows, getDate, getValue = () => 1, options = {}) => {
  const now = new Date();
  const buckets = [];
  for (let i = 11; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    buckets.push({
      key: `${d.getFullYear()}-${d.getMonth()}`,
      label: `${d.toLocaleString('en-GB', { month: 'short' })} ${String(d.getFullYear()).slice(2)}`,
      value: 0,
    });
  }
  const byKey = new Map(buckets.map((b) => [b.key, b]));
  (Array.isArray(rows) ? rows : []).forEach((row) => {
    const raw = getDate(row);
    const date = raw ? new Date(raw) : null;
    if (!date || Number.isNaN(date.getTime())) return;
    const bucket = byKey.get(`${date.getFullYear()}-${date.getMonth()}`);
    if (bucket) bucket.value += toCount(getValue(row));
  });
  return { title, kind: 'monthly', ...options, data: buckets.map(({ label, value }) => ({ label, value })) };
};

export const byDateDesc = (rows, getDate) =>
  [...(Array.isArray(rows) ? rows : [])].sort((a, b) => {
    const ta = new Date(getDate(a) || 0).getTime() || 0;
    const tb = new Date(getDate(b) || 0).getTime() || 0;
    return tb - ta;
  });

// Recent-activity panel payload; empty items still render the panel with
// its honest "No recent activity yet." state.
export const recentActivity = (items, viewAll) => ({
  title: 'Recent Activity',
  viewAll,
  items: (Array.isArray(items) ? items : []).filter(Boolean).slice(0, 4),
});

// Turn a dashboard's own shortcut/service destinations into count cards
// (Super Admin standard): real badge count, 0 when none is known yet,
// destination preserved exactly.
export const shortcutCards = (items) =>
  (Array.isArray(items) ? items : []).filter(Boolean).map((item) => ({
    label: item.label,
    value: fmtCount(item.badge ?? item.count ?? 0),
    detail: item.description || item.detail,
    ...(item.to ? { to: item.to } : {}),
    ...(item.onClick ? { onClick: item.onClick } : {}),
    ...(item.scrollTo ? { scrollTo: item.scrollTo } : {}),
  }));
