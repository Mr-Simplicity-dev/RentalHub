const MAX_PAGE_SIZE = 100;
const MAX_OFFSET = 100000;

function positiveInteger(raw, fallback) {
  if (raw === undefined || raw === null || raw === '') return fallback;
  if (!['number', 'string'].includes(typeof raw)) throw invalidPagination();
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1) throw invalidPagination();
  return value;
}

function invalidPagination() {
  return Object.assign(new Error('Invalid page or page size. Choose a positive number and narrow the search for very deep result pages.'), { code: 'INVALID_PROPERTY_PAGINATION', statusCode: 400 });
}

function normalizePropertyPagination({ page, limit } = {}, defaults = {}) {
  const normalizedPage = positiveInteger(page, defaults.page || 1);
  const normalizedLimit = Math.min(positiveInteger(limit, defaults.limit || 20), MAX_PAGE_SIZE);
  const offset = (normalizedPage - 1) * normalizedLimit;
  if (!Number.isSafeInteger(offset) || offset > MAX_OFFSET) throw invalidPagination();
  return { page: normalizedPage, limit: normalizedLimit, offset };
}

module.exports = { normalizePropertyPagination, MAX_PAGE_SIZE, MAX_OFFSET };