/**
 * Background jobs:
 *  - activate scheduled assignments at their start time
 *  - remind Counters before a deadline
 *  - flag overdue assignments (and tell Finance)
 *  - expire temporary Counter credentials (history is kept)
 */
import { exec, q, tx } from '../db/pool';
import { audit, notify, usersWithPermission } from '../utils/audit';
import { getConfig } from '../utils/config';
import { activateAssignment, refreshSessionStatus } from './workflow';

let running = false;

/** One bad row must not stop the rest of the tick (it would fail again every minute and block every later job). */
async function each<T>(rows: T[], job: string, fn: (row: T) => Promise<unknown>) {
  for (const row of rows) {
    try {
      await fn(row);
    } catch (e) {
      console.error(`[scheduler] ${job} failed for`, row, e);
    }
  }
}

export async function runSchedulerTick() {
  if (running) return;
  running = true;
  try {
    // 1. activation
    const due = await q<{ assignment_id: number }>(
      `SELECT assignment_id FROM count_assignments WHERE status = 'SCHEDULED' AND start_at <= NOW()`,
    );
    await each(due, 'activation', (a) => tx((conn) => activateAssignment(conn, a.assignment_id, null)));

    // 2. reminders
    const cfg = await getConfig();
    const soon = await q<any>(
      `SELECT assignment_id, assignment_code, counter_id, deadline_at FROM count_assignments
        WHERE status = 'ACTIVE' AND reminder_sent_at IS NULL
          AND deadline_at > NOW() AND deadline_at <= DATE_ADD(NOW(), INTERVAL ? MINUTE)`,
      [cfg.deadline_reminder_minutes],
    );
    await each(soon, 'reminder', async (a) => {
      await notify([a.counter_id], {
        type: 'DEADLINE_REMINDER', title: 'Deadline approaching',
        message: `${a.assignment_code} is due at ${a.deadline_at.toLocaleTimeString()}. Submit your counts before then.`,
        link: `/count/${a.assignment_id}`,
      });
      await exec('UPDATE count_assignments SET reminder_sent_at = NOW() WHERE assignment_id = ?', [a.assignment_id]);
    });

    // 3. overdue
    const overdue = await q<any>(
      `SELECT a.assignment_id, a.assignment_code, a.counter_id, a.created_by, a.session_id, s.location_id, u.username
         FROM count_assignments a JOIN stock_count_sessions s ON s.session_id = a.session_id JOIN users u ON u.user_id = a.counter_id
        WHERE a.status = 'ACTIVE' AND a.deadline_at <= NOW()`,
    );
    await each(overdue, 'overdue', (a) =>
      tx(async (conn) => {
        await exec(`UPDATE count_assignments SET status = 'OVERDUE' WHERE assignment_id = ? AND status = 'ACTIVE'`, [a.assignment_id], conn);
        const managers = await usersWithPermission('assignment.manage', a.location_id, conn);
        await notify([a.created_by, ...managers], {
          type: 'ASSIGNMENT_OVERDUE', title: 'Assignment overdue',
          message: `${a.assignment_code} (${a.username}) passed its deadline without being submitted.`,
          link: `/sessions/${a.session_id}?tab=assignments`,
        }, conn);
        await notify([a.counter_id], { type: 'ASSIGNMENT_OVERDUE', title: 'Deadline passed', message: `${a.assignment_code} is overdue. Contact Finance.` }, conn);
        await audit(null, { action: 'ASSIGNMENT_OVERDUE', entityType: 'assignment', entityId: a.assignment_id, summary: `${a.assignment_code} marked overdue` }, conn);
        await refreshSessionStatus(conn, a.session_id);
      }),
    );

    // 4. credential expiry
    const expired = await q<any>(
      `SELECT c.credential_id, c.user_id, u.username FROM counter_credentials c JOIN users u ON u.user_id = c.user_id
        WHERE c.status = 'ACTIVE' AND c.valid_until <= NOW()`,
    );
    await each(expired, 'credential expiry', (c) =>
      tx(async (conn) => {
        await exec(`UPDATE counter_credentials SET status = 'EXPIRED', closed_at = NOW() WHERE credential_id = ?`, [c.credential_id], conn);
        await exec(`UPDATE users SET status = 'EXPIRED' WHERE user_id = ? AND status = 'ACTIVE'`, [c.user_id], conn);
        await audit(null, { action: 'CREDENTIAL_EXPIRE', entityType: 'user', entityId: c.user_id, summary: `Temporary login ${c.username} expired` }, conn);
      }),
    );
  } catch (e) {
    console.error('[scheduler]', e);
  } finally {
    running = false;
  }
}

export function startScheduler(intervalSeconds: number) {
  runSchedulerTick();
  return setInterval(runSchedulerTick, intervalSeconds * 1000);
}
