import { TYPES } from './entry-format.mjs';

const SEQUENTIAL = /^\d{3}$/;

export function nextId(type, taken, date = new Date()) {
  if (!TYPES.includes(type)) throw new Error(`unknown entry type ${JSON.stringify(type)} (expected ${TYPES.join('|')})`);
  const prefix = `${type}-${date.toISOString().slice(0, 10).replaceAll('-', '')}-`;
  const used = taken.filter((id) => id.startsWith(prefix)).map((id) => id.slice(prefix.length)).filter((suffix) => SEQUENTIAL.test(suffix));
  const max = used.reduce((highest, suffix) => Math.max(highest, Number(suffix)), 0);
  if (max >= 999) throw new Error(`no sequential id left after ${prefix}999`);
  return `${prefix}${String(max + 1).padStart(3, '0')}`;
}
