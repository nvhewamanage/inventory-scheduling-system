/**
 * Walking order for counting: Rack & Bin first, then material number.
 *
 *  - Rack & Bin codes like 28-K-M-N are compared part by part, numbers as numbers (3 before 28).
 *  - A partial code (28-K) goes after the fully located materials of the same rack.
 *  - Materials with no Rack & Bin go last ("Unlocated").
 *  - Within one bin: real material numbers in order, then rows without a number in sheet order.
 */
import { createHash } from 'crypto';

const natural = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** Empty, spaces, "-" and "N/A" all mean "missing" (Rack & Bin or material number). */
export function cleanMissing(v: unknown): string {
  const s = String(v ?? '').trim();
  return s === '' || /^-+$/.test(s) || /^n\s*\/?\s*a$/i.test(s) ? '' : s;
}
export const cleanRackBin = cleanMissing;

/** Rows uploaded without a material number get this marker as their code. It is never shown as a real number. */
export const NO_CODE_PREFIX = 'NO-CODE-';
export const isNoCode = (matCode: string) => matCode.startsWith(NO_CODE_PREFIX);

/**
 * The same description at the same Rack & Bin gives the same marker, so uploading the sheet again
 * (whether or not it has Plant/SLoc filled in) updates the row instead of adding a copy.
 * Two such rows in one sheet are refused by the parser, so they never overwrite each other.
 */
export function noCodeFor(description: string, rackBin: string): string {
  const key = `${description.trim().toUpperCase()}|${rackBin.trim().toUpperCase()}`;
  return NO_CODE_PREFIX + createHash('sha1').update(key).digest('hex').slice(0, 12).toUpperCase();
}

export interface WalkItem { rackBin: string; matCode: string; sheetOrder: number }

function compareRackBin(a: string, b: string): number {
  const ra = cleanRackBin(a), rb = cleanRackBin(b);
  if (!ra || !rb) return (ra ? 0 : 1) - (rb ? 0 : 1); // unlocated last
  const pa = ra.split('-'), pb = rb.split('-');
  for (let i = 0; i < Math.min(pa.length, pb.length); i++) {
    const c = natural.compare(pa[i], pb[i]);
    if (c) return c;
  }
  return pb.length - pa.length; // same start: the shorter (less exact) code goes after
}

export function compareWalk(a: WalkItem, b: WalkItem): number {
  return (
    compareRackBin(a.rackBin, b.rackBin) ||
    (isNoCode(a.matCode) ? 1 : 0) - (isNoCode(b.matCode) ? 1 : 0) ||
    (isNoCode(a.matCode) ? 0 : natural.compare(a.matCode, b.matCode)) ||
    a.sheetOrder - b.sheetOrder
  );
}
