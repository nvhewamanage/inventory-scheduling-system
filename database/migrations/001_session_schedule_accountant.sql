-- 001 · Session scheduling and responsible Accountant
-- Additive only: three nullable columns + a foreign key. Existing data is untouched.
-- Applied by `npm run db:migrate` (backend), which skips migrations already applied.

ALTER TABLE stock_count_sessions
  ADD COLUMN scheduled_start_at DATETIME NULL AFTER notes,
  ADD COLUMN planned_end_at     DATETIME NULL AFTER scheduled_start_at,
  ADD COLUMN accountant_id      INT UNSIGNED NULL AFTER planned_end_at,
  ADD CONSTRAINT fk_ses_accountant FOREIGN KEY (accountant_id) REFERENCES users(user_id);
