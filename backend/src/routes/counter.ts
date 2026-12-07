/** Endpoints used by temporary Counter accounts. Counters only ever see their own assignments. */
import { Router } from 'express';
import { z } from 'zod';
import { one, q } from '../db/pool';
import { requirePerm } from '../middleware/auth';
import { getConfig } from '../utils/config';
import { notFound, parse } from '../utils/http';
import * as wf from '../services/workflow';

const r = Router();
r.use('/counter', requirePerm('count.submit'));

r.get('/counter/assignments', async (req, res) => {
  const rows = await q(
    `SELECT a.assignment_id AS id, a.assignment_code AS code, a.assignment_type AS type, a.title, a.status,
            a.start_at AS startAt, a.deadline_at AS deadlineAt, a.submitted_at AS submittedAt,
            s.session_code AS sessionCode, s.session_name AS sessionName, l.location_code AS locationCode, l.location_name AS locationName,
            (SELECT GROUP_CONCAT(DISTINCT st.sloc_code) FROM assignment_items ai JOIN session_items si ON si.session_item_id = ai.session_item_id
               JOIN stock_records sr ON sr.stock_record_id = si.stock_record_id JOIN stores st ON st.store_id = sr.store_id WHERE ai.assignment_id = a.assignment_id) AS stores,
            (SELECT COUNT(*) FROM assignment_items ai WHERE ai.assignment_id = a.assignment_id) AS items,
            (SELECT COUNT(*) FROM assignment_items ai WHERE ai.assignment_id = a.assignment_id AND ai.draft_qty IS NOT NULL) AS counted
       FROM count_assignments a JOIN stock_count_sessions s ON s.session_id = a.session_id JOIN locations l ON l.location_id = s.location_id
      WHERE a.counter_id = ? AND a.status <> 'CANCELLED'
      ORDER BY FIELD(a.status,'ACTIVE','OVERDUE','SCHEDULED','SUBMITTED'), a.deadline_at`,
    [req.user!.id],
  );
  res.json(rows);
});

r.get('/counter/assignments/:id', async (req, res) => {
  const a = await one<any>(
    `SELECT a.assignment_id AS id, a.assignment_code AS code, a.assignment_type AS type, a.title, a.status,
            a.start_at AS startAt, a.deadline_at AS deadlineAt, a.submitted_at AS submittedAt,
            s.session_code AS sessionCode, s.session_name AS sessionName, l.location_code AS locationCode, l.location_name AS locationName
       FROM count_assignments a JOIN stock_count_sessions s ON s.session_id = a.session_id JOIN locations l ON l.location_id = s.location_id
      WHERE a.assignment_id = ? AND a.counter_id = ?`,
    [req.params.id, req.user!.id],
  );
  if (!a) throw notFound('Assignment');
  const cfg = await getConfig();
  // Items are only revealed once the assignment has started.
  const items = a.status === 'SCHEDULED' ? [] : await q<any>(
    `SELECT si.session_item_id AS id, ai.seq_no AS seqNo, sr.ser_no AS serNo, m.mat_code AS matCode, m.description, m.unit,
            st.sloc_code AS sloc, sr.rack_bin AS rackBin, ai.draft_qty AS qty, ai.issue_note AS note, ai.counted_at AS countedAt,
            si.attempts + IF(a.status = 'SUBMITTED', 0, 1) AS attempt
            ${cfg.blind_count ? '' : ', si.book_qty AS bookQty'}
       FROM assignment_items ai JOIN count_assignments a ON a.assignment_id = ai.assignment_id
       JOIN session_items si ON si.session_item_id = ai.session_item_id
       JOIN stock_records sr ON sr.stock_record_id = si.stock_record_id JOIN materials m ON m.material_id = sr.material_id
       JOIN stores st ON st.store_id = sr.store_id
      WHERE ai.assignment_id = ? ORDER BY st.sloc_code, ai.seq_no`,
    [a.id],
  );
  res.json({ ...a, blindCount: cfg.blind_count, items });
});

r.put('/counter/assignments/:id/items/:itemId', async (req, res) => {
  const b = parse(z.object({ qty: z.number().min(0).nullable(), note: z.string().trim().max(255).optional().nullable() }), req.body);
  await wf.saveDraftCount(req.user!, Number(req.params.id), Number(req.params.itemId), b.qty, b.note || null);
  res.json({ ok: true });
});

r.post('/counter/assignments/:id/submit', async (req, res) => {
  res.json(await wf.submitAssignment(req.user!, Number(req.params.id)));
});

export default r;
