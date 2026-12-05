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

const SMALL = ['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve','thirteen','fourteen','fifteen','sixteen','seventeen','eighteen','nineteen'];
const TENS = ['', '', 'twenty','thirty','forty','fifty','sixty','seventy','eighty','ninety'];
const SCALES = ['', 'thousand','million','billion','trillion','quadrillion','quintillion','sextillion','septillion','octillion','nonillion','decillion'];

function underThousand(value) {
  const hundred = Math.floor(value / 100), rest = value % 100;
  const tail = rest < 20 ? (rest ? SMALL[rest] : '') : TENS[Math.floor(rest / 10)] + (rest % 10 ? '-' + SMALL[rest % 10] : '');
  return hundred ? SMALL[hundred] + ' hundred' + (tail ? ' and ' + tail : '') : tail;
}

function wholeWords(digits) {
  const text = digits.replace(/^0+/, '') || '0';
  if (text === '0') return 'zero';
  const groups = [];
  for (let end = text.length, scale = 0; end > 0; end -= 3, scale++) {
    if (scale >= SCALES.length) return '';
    const value = Number(text.slice(Math.max(0, end - 3), end));
    if (value) groups.unshift({ value, scale, words: underThousand(value) + (SCALES[scale] ? ' ' + SCALES[scale] : '') });
  }
  return groups.map((group, index) => (index === 0 ? '' : index === groups.length - 1 && group.scale === 0 && group.value < 100 ? ' and ' : ', ') + group.words).join('');
}

export function rentAmountInWords(value) {
  const clean = normalizeRentInput(value);
  if (!clean || !/\d/.test(clean)) return '';
  const [whole = '0', fraction = ''] = clean.split('.');
  const words = wholeWords(whole || '0');
  if (!words) return '';
  const kobo = Number(fraction.padEnd(2, '0'));
  const result = words + ' naira' + (kobo ? ' and ' + underThousand(kobo) + ' kobo' : '') + ' only.';
  return result.charAt(0).toUpperCase() + result.slice(1);
}
