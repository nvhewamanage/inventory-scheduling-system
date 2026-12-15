/**
 * Excel / PDF output using the CPSTL 12-column material-sheet layout:
 * Ser# | Mat Code | Description | Unit | Plant | SLoc | Rack & Bin | Book Balance | Unit Price | 1st Count | 2nd Count | Short
 */
import fs from 'fs';
import path from 'path';
import PDFDocument from 'pdfkit';
import * as XLSX from 'xlsx';
import { cleanMissing, cleanRackBin, isNoCode, noCodeFor } from './walkOrder';

const LOGO = path.resolve(__dirname, '../../assets/cpstl-logo.png');

export const CPSTL_COLUMNS = [
  'Ser#', 'Mat Code', 'Description', 'Unit', 'Plant', 'SLoc', 'Rack & Bin',
  'Book Balance', 'Unit Price', '1st Count', '2nd Count', 'Short',
] as const;

export interface SheetRow {
  serNo: number | string | null;
  matCode: string;
  description: string;
  unit: string;
  plant: string;
  sloc: string;
  rackBin: string;
  bookBalance: number | null;
  unitPrice: number | null;
  count1?: number | null;
  count2?: number | null;
  short?: number | null;
}

const toArray = (r: SheetRow) => [
  r.serNo ?? '', isNoCode(r.matCode) ? '' : r.matCode, r.description, r.unit, r.plant, r.sloc, r.rackBin,
  r.bookBalance ?? '', r.unitPrice ?? '', r.count1 ?? '', r.count2 ?? '', r.short ?? '',
];

export const UNLOCATED_HEADING = 'Unlocated: no Rack & Bin. Find these in the store.';

/**
 * Where the "Unlocated" heading goes in a list sorted in walking order: before the first row
 * without a Rack & Bin, if every row after it has none either. -1 when there is no such tail.
 */
export function unlocatedStart(rows: SheetRow[]): number {
  const i = rows.findIndex((r) => !cleanRackBin(r.rackBin));
  return i >= 0 && rows.slice(i).every((r) => !cleanRackBin(r.rackBin)) ? i : -1;
}

/**
 * Build an .xlsx with an INVENTORY sheet in the CPSTL layout. Mat Code is forced to text.
 * `blind` leaves Book Balance and Short empty, for sheets handed to Counters.
 * `unlocatedHeading` puts a heading above the materials with no Rack & Bin (count sheets).
 * It sits alone in the first column, so uploading the sheet again skips it as a blank line.
 */
export function materialSheetXlsx(rows: SheetRow[], title?: string, blind = false, unlocatedHeading = false): Buffer {
  const header: (string | number)[][] = [];
  if (title) header.push([title], []);
  const body: (string | number)[][] = rows.map((r) => {
    const a = toArray(r);
    if (blind) { a[7] = ''; a[11] = ''; }
    return a;
  });
  const cut = unlocatedHeading ? unlocatedStart(rows) : -1;
  if (cut >= 0) body.splice(cut, 0, [UNLOCATED_HEADING]);
  const aoa = [...header, [...CPSTL_COLUMNS], ...body];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const start = header.length + 1;
  body.forEach((_, i) => {
    const cell = ws[XLSX.utils.encode_cell({ r: start + i, c: 1 })];
    if (cell) { cell.t = 's'; cell.v = String(cell.v); }
  });
  ws['!cols'] = [6, 16, 44, 6, 7, 7, 12, 13, 12, 10, 10, 10].map((wch) => ({ wch }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'INVENTORY');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

/** Any table as an .xlsx file (used by the reports). */
export function tableXlsx(sheetName: string, columns: { key: string; label: string }[], rows: Record<string, unknown>[]): Buffer {
  const aoa = [columns.map((c) => c.label), ...rows.map((r) => columns.map((c) => (r[c.key] ?? '') as any))];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = columns.map((c) => ({ wch: Math.max(10, Math.min(45, c.label.length + 6)) }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

interface PdfColumn { label: string; width: number; align?: 'left' | 'right' | 'center' }

/** Landscape A4 table PDF with repeating headers and page numbers. */
export function tablePdf(opts: { org: string; title: string; subtitle?: string; columns: PdfColumn[]; rows: (string | number)[][]; signatures?: boolean }): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 28, bufferPages: true });
    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const left = doc.page.margins.left;
    const usable = doc.page.width - left - doc.page.margins.right;
    const total = opts.columns.reduce((s, c) => s + c.width, 0);
    const widths = opts.columns.map((c) => (c.width / total) * usable);
    const bottom = doc.page.height - doc.page.margins.bottom - 20;

    const tx = fs.existsSync(LOGO) ? left + 50 : left;
    const drawTitle = () => {
      if (tx !== left) doc.image(LOGO, left, 22, { fit: [42, 42] });
      doc.fillColor('#0b3a6e').font('Helvetica-Bold').fontSize(9).text(opts.org.toUpperCase(), tx, 28);
      doc.fillColor('#111').fontSize(15).text(opts.title, tx, 42);
      if (opts.subtitle) doc.font('Helvetica').fontSize(8.5).fillColor('#555').text(opts.subtitle, tx, 61);
      doc.moveTo(left, 76).lineTo(left + usable, 76).strokeColor('#0b3a6e').lineWidth(1).stroke();
      return 84;
    };
    const drawHeader = (y: number) => {
      doc.rect(left, y, usable, 18).fill('#0b3a6e');
      let x = left;
      doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#fff');
      opts.columns.forEach((c, i) => {
        doc.text(c.label, x + 3, y + 5, { width: widths[i] - 6, align: c.align ?? 'left', lineBreak: false });
        x += widths[i];
      });
      return y + 18;
    };

    let y = drawHeader(drawTitle());
    doc.font('Helvetica').fontSize(7.5);
    opts.rows.forEach((row, ri) => {
      const h = Math.max(15, ...row.map((v, i) => doc.heightOfString(String(v ?? ''), { width: widths[i] - 6 }) + 6));
      if (y + h > bottom) {
        doc.addPage();
        y = drawHeader(drawTitle());
        doc.font('Helvetica').fontSize(7.5);
      }
      if (ri % 2 === 1) doc.rect(left, y, usable, h).fill('#f1f5f9');
      let x = left;
      doc.fillColor('#111');
      row.forEach((v, i) => {
        doc.text(String(v ?? ''), x + 3, y + 4, { width: widths[i] - 6, align: opts.columns[i].align ?? 'left' });
        x += widths[i];
      });
      doc.moveTo(left, y + h).lineTo(left + usable, y + h).strokeColor('#e2e8f0').lineWidth(0.5).stroke();
      y += h;
    });

    if (opts.signatures) {
      if (y + 70 > bottom) { doc.addPage(); y = drawTitle(); }
      y += 36;
      const w = usable / 3;
      ['Counted by', 'Verified by (Finance)', 'Approved by'].forEach((label, i) => {
        const x = left + i * w;
        doc.moveTo(x + 10, y).lineTo(x + w - 20, y).strokeColor('#333').stroke();
        doc.fontSize(8).fillColor('#333').text(`${label}  ·  Name / Signature / Date`, x + 10, y + 4, { width: w - 30 });
      });
    }

    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      doc.fontSize(7).fillColor('#777').text(
        `Generated ${new Date().toLocaleString()}  ·  Page ${i + 1} of ${range.count}`,
        left, doc.page.height - 22, { width: usable, align: 'right', lineBreak: false },
      );
    }
    doc.end();
  });
}

export const MATERIAL_PDF_COLUMNS: PdfColumn[] = [
  { label: 'Ser#', width: 4 }, { label: 'Mat Code', width: 10 }, { label: 'Description', width: 26 },
  { label: 'Unit', width: 4 }, { label: 'Plant', width: 5 }, { label: 'SLoc', width: 5 },
  { label: 'Rack & Bin', width: 8 }, { label: 'Book Balance', width: 8, align: 'right' },
  { label: 'Unit Price', width: 8, align: 'right' }, { label: '1st Count', width: 7, align: 'right' },
  { label: '2nd Count', width: 7, align: 'right' }, { label: 'Short', width: 6, align: 'right' },
];

export const materialPdfRows = (rows: SheetRow[], blind = false, unlocatedHeading = false) => {
  const out = rows.map((r) => {
    const a = toArray(r);
    if (blind) { a[7] = ''; a[11] = ''; }
    return a.map((v) => (typeof v === 'number' ? v.toLocaleString('en-US', { maximumFractionDigits: 3 }) : v));
  });
  const cut = unlocatedHeading ? unlocatedStart(rows) : -1;
  if (cut >= 0) out.splice(cut, 0, ['', '', UNLOCATED_HEADING, '', '', '', '', '', '', '', '', '']);
  return out;
};

// --- Import ---
export interface ImportedRow {
  rowNo: number;
  serNo: number | null;
  matCode: string;
  description: string;
  unit: string;
  plant: string;
  sloc: string;
  rackBin: string;
  bookBalance: number;
  unitPrice: number;
}

const norm = (s: unknown) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const HEADER_MAP: Record<string, keyof ImportedRow> = {
  ser: 'serNo', serno: 'serNo', serial: 'serNo',
  matcode: 'matCode', material: 'matCode', materialcode: 'matCode',
  description: 'description', materialdescription: 'description',
  unit: 'unit', uom: 'unit', bun: 'unit',
  plant: 'plant', sloc: 'sloc', storagelocation: 'sloc',
  rackbin: 'rackBin', rackandbin: 'rackBin', bin: 'rackBin', storagebin: 'rackBin',
  bookbalance: 'bookBalance', balance: 'bookBalance', unrestricted: 'bookBalance',
  unitprice: 'unitPrice', price: 'unitPrice',
};

/** Read the INVENTORY sheet (or first sheet) of .xls/.xlsx in the CPSTL layout. Keeps Mat Code text exactly (raw: false). */
export function parseMaterialWorkbook(buf: Buffer, opts: { storeKnown?: boolean } = {}): { rows: ImportedRow[]; errors: { rowNo: number; message: string }[]; sheet: string } {
  const wb = XLSX.read(buf, { type: 'buffer', cellText: true, cellDates: false });
  const sheetName = wb.SheetNames.find((n) => n.trim().toUpperCase() === 'INVENTORY') ?? wb.SheetNames[0];
  const ws = wb.Sheets[sheetName];
  const raw = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1, raw: false, defval: '' });
  const rawNum = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1, raw: true, defval: '' });

  const headerIdx = raw.findIndex((r) => r.some((c: unknown) => norm(c) === 'matcode') && r.some((c: unknown) => norm(c).startsWith('description')));
  if (headerIdx < 0) throw new Error('Could not find the header row (expected columns such as "Mat Code" and "Description")');
  const cols: Partial<Record<keyof ImportedRow, number>> = {};
  raw[headerIdx].forEach((c: unknown, i: number) => {
    const key = HEADER_MAP[norm(c)];
    if (key && cols[key] === undefined) cols[key] = i;
  });
  // Plant and SLoc may be left out when the file is uploaded straight into one store
  for (const k of opts.storeKnown ? (['matCode', 'description'] as const) : (['matCode', 'description', 'plant', 'sloc'] as const)) {
    if (cols[k] === undefined) throw new Error(`Missing required column: ${k}`);
  }
  const toNum = (v: unknown) => {
    if (typeof v === 'number') return v;
    const n = Number(String(v ?? '').replace(/,/g, '').trim());
    return isNaN(n) ? NaN : n;
  };
  const rows: ImportedRow[] = [];
  const errors: { rowNo: number; message: string }[] = [];
  const noCodeSeen = new Map<string, number>();
  for (let r = headerIdx + 1; r < raw.length; r++) {
    const line = raw[r];
    const get = (k: keyof ImportedRow) => (cols[k] !== undefined ? String(line[cols[k]!] ?? '').trim() : '');
    const getNum = (k: keyof ImportedRow) => (cols[k] !== undefined ? toNum(rawNum[r]?.[cols[k]!]) : 0);
    const code = cleanMissing(get('matCode'));
    const rackBin = cleanRackBin(get('rackBin'));
    const description = get('description');
    if (!code && !description && !rackBin) continue; // blank line
    const rowNo = r + 1;
    const book = getNum('bookBalance');
    const price = getNum('unitPrice');
    // A row needs at least a material number or a Rack & Bin, otherwise nobody could find it.
    if (!code && !rackBin) { errors.push({ rowNo, message: 'Needs a material number or a Rack & Bin' }); continue; }
    if (isNaN(book)) { errors.push({ rowNo, message: `Book Balance is not a number` }); continue; }
    if (isNaN(price)) { errors.push({ rowNo, message: `Unit Price is not a number` }); continue; }
    const ser = toNum(get('serNo'));
    const desc = description || '(no description)';
    let matCode = code;
    if (!code) {
      // Rows without a material number are told apart by description and Rack & Bin
      matCode = noCodeFor(desc, rackBin);
      const first = noCodeSeen.get(matCode);
      if (first) { errors.push({ rowNo, message: `Same description and Rack & Bin as row ${first}, and no material number. Add a material number to one of them.` }); continue; }
      noCodeSeen.set(matCode, rowNo);
    }
    rows.push({
      rowNo, serNo: isNaN(ser) || get('serNo') === '' ? null : ser,
      matCode,
      description: desc, unit: get('unit') || 'EA',
      plant: get('plant'), sloc: get('sloc'), rackBin,
      bookBalance: book || 0, unitPrice: price || 0,
    });
  }
  return { rows, errors, sheet: sheetName };
}
