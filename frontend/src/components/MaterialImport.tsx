import { useQueryClient } from '@tanstack/react-query';
import { FileDown, Upload } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, download, qs } from '../lib/api';
import { fmtNum, matNo } from '../lib/format';
import { Button, ErrorBox, Modal, Notice, useToast } from './ui';
import './MaterialImport.css';

/**
 * Upload a material list from Excel (CPSTL INVENTORY layout).
 * With `store`, every row goes into that store (Plant/SLoc may be blank; rows of another store are refused).
 * Without it, each row's Plant + SLoc decides the store.
 */
export function MaterialImport({ open, onClose, store }: { open: boolean; onClose: () => void; store?: any }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [updateBalances, setUpdateBalances] = useState(true);
  const [preview, setPreview] = useState<any>(null);
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setFile(null); setPreview(null); setErr(null); setUpdateBalances(true); } }, [open]);

  const run = async (mode: 'preview' | 'commit') => {
    if (!file) return;
    setBusy(true); setErr(null);
    const fd = new FormData();
    fd.append('file', file); fd.append('mode', mode); fd.append('updateBalances', String(updateBalances));
    if (store) fd.append('storeId', String(store.id));
    try {
      const r = await api.upload('/stock-records/import', fd);
      setPreview(r);
      if (mode === 'commit') {
        toast.ok(store ? `${store.name} list uploaded` : 'Import complete', `${r.created} new, ${r.updated} updated`);
        qc.invalidateQueries({ queryKey: ['inventory'] });
        qc.invalidateQueries({ queryKey: ['stores'] });
        qc.invalidateQueries({ queryKey: ['locations'] });
      }
    } catch (e) { setErr(e); } finally { setBusy(false); }
  };
  const template = () => download(`/stock-records/export${qs({ storeId: store.id, format: 'xlsx' })}`, `${store.plant}_${store.sloc}.xlsx`).catch((e) => toast.err(e));
  const changes = preview ? preview.created + preview.updated : 0;

  return (
    <Modal open={open} onClose={onClose} size="lg"
      title={store ? `Upload material list — ${store.plant} / ${store.sloc} ${store.name}` : 'Import material list (Excel)'}
      description={store
        ? 'Choose the Excel file of this store in the CPSTL layout (Ser#, Mat Code, Description, Unit, Plant, SLoc, Rack & Bin, Book Balance, Unit Price). Check the preview, then confirm.'
        : 'Reads the INVENTORY sheet in the CPSTL layout (Ser#, Mat Code, Description, Unit, Plant, SLoc, Rack & Bin, Book Balance, Unit Price…). Plant + SLoc must match an existing store.'}
      footer={<>
        <Button variant="secondary" onClick={onClose}>{preview?.committed ? 'Close' : 'Cancel'}</Button>
        {!preview?.committed && <Button variant="secondary" onClick={() => run('preview')} loading={busy && !preview} disabled={!file}>Check file</Button>}
        {preview && !preview.committed && <Button onClick={() => run('commit')} loading={busy} disabled={!changes}>{changes ? `Upload ${changes.toLocaleString()} change${changes === 1 ? '' : 's'}` : 'Nothing to change'}</Button>}
      </>}>
      <label className="import-drop">
        <Upload className="import-drop-icon" />
        <span className="import-drop-name">{file ? file.name : 'Choose an .xls or .xlsx file'}</span>
        <span className="import-drop-hint">{file ? `${(file.size / 1024).toFixed(0)} KB` : store ? `e.g. ${store.plant}.XLS or ${store.sloc}.XLS` : 'e.g. 3045.XLS, HARD.XLS'}</span>
        <input type="file" accept=".xls,.xlsx" hidden onChange={(e) => { setFile(e.target.files?.[0] ?? null); setPreview(null); }} />
      </label>
      {store && (
        <button type="button" className="import-template" onClick={template}>
          <FileDown className="import-template-icon" /> Download this store's current list (use it as the template)
        </button>
      )}
      <label className="import-option">
        <input type="checkbox" className="import-check" checked={updateBalances} onChange={(e) => { setUpdateBalances(e.target.checked); setPreview(null); }} />
        Update Book Balance and Unit Price of materials already in the list
      </label>
      <div className="import-gap"><ErrorBox error={err} /></div>
      {preview && (
        <div className="import-result">
          {preview.committed && <Notice tone="good">Uploaded. The material list now shows the new data.</Notice>}
          <div className="import-stats">
            {[['Rows read', preview.totalRows], ['New Mat Codes', preview.newMaterials], ['New in list', preview.created], ['Updated', preview.updated], ['Unchanged', preview.unchanged], ['Locked (in count)', preview.lockedSkipped]].map(([l, v]) => (
              <div key={l} className="import-stat"><div className="import-stat-value">{v}</div><div className="import-stat-label">{l}</div></div>
            ))}
          </div>
          {preview.unknownStores.length > 0 && <Notice tone="warning">Unknown Plant/SLoc (rows skipped): {preview.unknownStores.map((u: any) => `${u.store} (${u.rows})`).join(', ')}. Add these stores under Branches & stores first.</Notice>}
          {preview.errorCount > 0 && <Notice tone="warning">{preview.errorCount} row(s) skipped: {preview.errors.slice(0, 4).map((e: any) => `row ${e.rowNo}: ${e.message}`).join('; ')}{preview.errorCount > 4 ? '…' : ''}</Notice>}
          {preview.lockedSkipped > 0 && <Notice>{preview.lockedSkipped} material(s) are in an open stock count; their balances change only after that count closes.</Notice>}
          {(preview.noMaterialNumber > 0 || preview.noRackBin > 0) && (
            <Notice>
              {[preview.noMaterialNumber > 0 && `${fmtNum(preview.noMaterialNumber)} row(s) have no material number; they are kept and counted by their Rack & Bin.`,
                preview.noRackBin > 0 && `${fmtNum(preview.noRackBin)} row(s) have no Rack & Bin; they go at the end of the count list as "Unlocated".`].filter(Boolean).join(' ')}
            </Notice>
          )}
          {preview.sample.length > 0 && (
            <div className="import-sample scroll-thin">
              <table className="tbl"><thead><tr><th>Row</th><th>Mat Code</th><th>Description</th><th>Plant/SLoc</th><th>Rack & Bin</th><th className="num">Book</th></tr></thead>
                <tbody>{preview.sample.map((r: any) => <tr key={r.rowNo}><td>{r.rowNo}</td><td className="mono">{matNo(r.matCode)}</td><td className="import-desc">{r.description}</td><td className="mono">{r.plant}/{r.sloc}</td><td className="mono">{r.rackBin}</td><td className="num">{fmtNum(r.bookBalance)}</td></tr>)}</tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
