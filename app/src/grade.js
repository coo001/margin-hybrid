// Right/wrong is decided by code, never by a model.
export const norm = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, '').replace(/^[a-z]=/, '').replace(/[−–—]/g, '-').replace(/^\+/, '');
const value = (s) => {
  const n = norm(s); let m;
  if ((m = n.match(/^(-?\d+)\/(-?\d+)$/)) && +m[2] !== 0) return +m[1] / +m[2];
  if (/^-?\d*\.?\d+$/.test(n)) return +n;
  return null;
};
export function same(a, b) {
  if (norm(a) === norm(b)) return true;
  const x = value(a), y = value(b);
  return x !== null && y !== null && Math.abs(x - y) < 1e-9;
}
// status: 'correct' | 'wrong' | 'check' (model unsure or nothing usable was read -> a human decides)
export function grade({ final_answer, legible }, answerKey) {
  if (!legible || norm(final_answer) === '' || value(final_answer) === null) return 'check';
  return same(final_answer, answerKey) ? 'correct' : 'wrong';
}
