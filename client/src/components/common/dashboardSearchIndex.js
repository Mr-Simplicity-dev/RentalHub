// Dashboard-scoped search index: card labels/details/sections of the
// CURRENT dashboard only. DashboardKit registers every card/action/section
// it renders for a dashboard (including cards hidden behind "More"), and
// the shells additionally index clickable cards + headings/sections found
// in the dashboard's own <main>, so typing a visible card label (e.g.
// "Captured" in Marketing) finds it and clicking opens its details.
// Nothing outside the current dashboard is ever indexed here.
const registry = new Map();
let nextId = 1;

export const normalizeSearchText = (value) =>
  String(value ?? '').toLowerCase().replace(/\s+/g, ' ').trim();

export function registerDashboardSearchItems(items) {
  const id = nextId++;
  registry.set(id, (items || []).filter((item) => item && item.title));
  return () => { registry.delete(id); };
}

const scoreItem = (item, q) => {
  const title = normalizeSearchText(item.title);
  const detail = normalizeSearchText([item.detail, item.subtitle, item.keywords].filter(Boolean).join(' '));
  if (title === q) return 0;
  if (title.startsWith(q)) return 1;
  if (title.includes(q)) return 2;
  if (detail.includes(q)) return 3;
  // Every typed word appears somewhere in title/detail (e.g. "surveys captured").
  const words = q.split(' ').filter(Boolean);
  if (words.length > 1 && words.every((w) => `${title} ${detail}`.includes(w))) return 4;
  return -1;
};

export function searchRegisteredDashboardItems(query, limit = 8) {
  const q = normalizeSearchText(query);
  if (q.length < 2) return [];
  const seen = new Set();
  const matches = [];
  registry.forEach((items) => {
    items.forEach((item) => {
      const score = scoreItem(item, q);
      if (score < 0) return;
      const key = normalizeSearchText(item.title);
      if (seen.has(key)) return;
      seen.add(key);
      matches.push({ ...item, score });
    });
  });
  return matches.sort((a, b) => a.score - b.score).slice(0, limit);
}

const SKIP_LABELS = /^(more|show less|show more|close|dismiss|search|menu|log ?out|notifications?|messages?|help|back|overview|go|view all|refresh|hide|show|enable sounds?|answer|decline|×|x)$/i;
const cleanText = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();
const isVisible = (el) => {
  if (!el || typeof el.getBoundingClientRect !== 'function') return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
};

// Index the current dashboard's own rendered cards/sections. Clicking a
// card result clicks the real card, which opens its detail modal/page —
// exactly as clicking the card itself does. Section/heading results open
// the section's primary card/action when it has one.
export function collectDomDashboardSearchItems(query, limit = 8) {
  const q = normalizeSearchText(query);
  if (q.length < 2 || typeof document === 'undefined') return [];
  const root = document.querySelector('main') || document.body;
  if (!root) return [];
  const seen = new Set();
  const matches = [];
  const push = (item) => {
    const key = normalizeSearchText(item.title);
    if (!key || seen.has(key)) return;
    const score = scoreItem(item, q);
    if (score < 0) return;
    seen.add(key);
    matches.push({ ...item, score });
  };

  root.querySelectorAll('button, a[href]').forEach((el) => {
    if (el.closest('form[role="search"], [role="dialog"]')) return;
    if (!isVisible(el)) return;
    const aria = cleanText(el.getAttribute('aria-label')).replace(/\s+details$/i, '');
    const text = cleanText(el.innerText || el.textContent);
    const title = aria || text.split(' ').slice(0, 8).join(' ');
    if (!title || title.length > 90 || SKIP_LABELS.test(title)) return;
    push({
      type: 'card',
      id: `dom-card-${normalizeSearchText(title)}`,
      title,
      subtitle: text && normalizeSearchText(text) !== normalizeSearchText(title)
        ? text.slice(0, 110)
        : 'Open details',
      detail: text,
      open: () => el.click(),
    });
  });

  root.querySelectorAll('section[aria-label], h1, h2, h3, h4').forEach((el) => {
    if (!isVisible(el)) return;
    const title = cleanText(el.getAttribute?.('aria-label') || el.innerText || el.textContent);
    if (!title || title.length > 90 || SKIP_LABELS.test(title)) return;
    const section = el.tagName === 'SECTION' ? el : el.closest('section, [id]');
    push({
      type: 'section',
      id: `dom-section-${normalizeSearchText(title)}`,
      title,
      subtitle: 'Section in this dashboard',
      detail: '', // title-only: section body text would match unrelated queries
      open: () => {
        const target = section?.querySelector('button, a[href]');
        if (target && !SKIP_LABELS.test(cleanText(target.getAttribute('aria-label') || target.innerText))) {
          target.click();
        } else {
          (section || el).scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      },
    });
  });

  return matches.sort((a, b) => a.score - b.score).slice(0, limit);
}

// Local (this dashboard's cards/sections/pages) first, then scoped records.
export function mergeDashboardSearchResults(localResults, recordResults, limit = 12) {
  const seen = new Set();
  const merged = [];
  [...(localResults || []), ...(recordResults || [])].forEach((result) => {
    if (!result) return;
    const key = `${result.type || ''}:${normalizeSearchText(result.title)}:${result.path || ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    merged.push(result);
  });
  return merged.slice(0, limit);
}
