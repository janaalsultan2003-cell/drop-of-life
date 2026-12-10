export function priorityTone(p) {
  if (p === 'veryUrgent') return 'danger';
  if (p === 'urgent') return 'warning';
  if (p === 'scheduled') return 'info';
  return 'neutral';
}

/* ------------------------------ Validation ------------------------------ */

// Allowed name characters: Arabic, English, space
const NAME_CHARS = 'A-Za-z\\u0621-\\u063A\\u0641-\\u064A\\u064B-\\u0652\\u0670-\\u06D3\\s';
const NAME_RE = new RegExp(`^[${NAME_CHARS}]+$`);
const NOT_NAME_RE = new RegExp(`[^${NAME_CHARS}]`, 'g');

// Letters only
export const lettersOnly = (s) => s.replace(NOT_NAME_RE, '');
export const isName = (s) => s.trim().length >= 2 && NAME_RE.test(s.trim());

// Saudi mobile: 05 + 8 digits
export const isSaudiPhone = (s) => /^05\d{8}$/.test(s);
export const isEmail = (s) => /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(s.trim());
// National ID (1) or Iqama (2), 10 digits
export const isNationalId = (s) => /^[12]\d{9}$/.test(s);

// Password rules
export const passwordRules = (p) => [p.length >= 8, /[a-z]/.test(p) && /[A-Z]/.test(p), /[0-9]/.test(p)];

export function ageFrom(dob) {
  const d = new Date(dob), now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  if (now.getMonth() < d.getMonth() || (now.getMonth() === d.getMonth() && now.getDate() < d.getDate())) age--;
  return age;
}
export const MIN_AGE = 18, MAX_AGE = 65;

/* ------------------------------ Dates & storage ------------------------------ */

// Gregorian calendar, Latin digits
// Isolate blood type in Arabic text
export const ltr = (x) => `\u2066${x}\u2069`;

export const locale = (lang) => (lang === 'ar' ? 'ar-SA-u-nu-latn-ca-gregory' : 'en-GB');
export const formatDate = (d, lang, options) => new Date(d).toLocaleDateString(locale(lang), options);

// Safe local/session storage
export function readStore(key, fallback = null, session = false) {
  try {
    const v = (session ? sessionStorage : localStorage).getItem(key);
    return v == null ? fallback : JSON.parse(v) ?? fallback;
  } catch { return fallback; }
}
export function writeStore(key, value, session = false) {
  try { (session ? sessionStorage : localStorage).setItem(key, JSON.stringify(value)); } catch { /* storage unavailable */ }
}
