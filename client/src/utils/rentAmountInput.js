export const normalizeRentInput = (value, previous = '') => {
  const clean = String(value ?? '').replace(/[₦,\s]/g, '');
  return /^\d*(?:\.\d{0,2})?$/.test(clean) ? clean : previous;
};

export const formatRentInput = (value) => {
  const clean = normalizeRentInput(value);
  const [integer, decimal] = clean.split('.');
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return decimal === undefined ? grouped : grouped + '.' + decimal;
};
