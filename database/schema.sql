--  First sign-in: username `head`, password `Cpstl@2026`. The system asks
--  for a new password straight away.
--
--  Things worth knowing before changing it:
--  * A stock record is material + store + Rack & Bin. The Mat Code on its own
--    isn't unique.
--  * session_items.active_lock is unique, so a stock record can only be in one
--    open count at a time. It's set back to NULL when the count closes or is
--    cancelled.
--  * Rows in count_entries and audit_logs can't be updated or deleted; triggers
--    stop it.
--  * Locations are flat. We don't assume Depots belong to a Plant.
-- =====================================================================

CREATE DATABASE IF NOT EXISTS cpstl_ims CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE cpstl_ims;

SET FOREIGN_KEY_CHECKS = 0;
DROP TABLE IF EXISTS document_request_items, document_requests, notifications, audit_logs,
  approvals, discrepancies, recount_requests, count_entries, assignment_items, count_assignments,
  session_items, session_stores, stock_count_sessions, credential_resets, counter_credentials,
  user_locations, users, role_permissions, permissions, roles, stock_records, materials, stores,
  locations, system_config, schema_migrations;
SET FOREIGN_KEY_CHECKS = 1;

-- ---------------------------------------------------------------- organisation
CREATE TABLE locations (
  location_id    INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  location_code  VARCHAR(20)  NOT NULL,              -- e.g. plant code 3021
  location_name  VARCHAR(120) NOT NULL,
  location_type  ENUM('PLANT','BRANCH','DEPOT') NOT NULL DEFAULT 'PLANT',
  address        VARCHAR(255) NULL,
  status         ENUM('ACTIVE','INACTIVE','ONBOARDING') NOT NULL DEFAULT 'ACTIVE',
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_location_code (location_code)
) ENGINE=InnoDB;

CREATE TABLE stores (
  store_id     INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  location_id  INT UNSIGNED NOT NULL,
  sloc_code    VARCHAR(20)  NOT NULL,                -- SLoc, e.g. HARD, REVN
  store_name   VARCHAR(120) NOT NULL,
  status       ENUM('ACTIVE','INACTIVE') NOT NULL DEFAULT 'ACTIVE',
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_store_loc_sloc (location_id, sloc_code),
  CONSTRAINT fk_store_location FOREIGN KEY (location_id) REFERENCES locations(location_id)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------- inventory
CREATE TABLE materials (
  material_id  INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  mat_code     VARCHAR(40)  NOT NULL,                -- kept as text: leading zeros / trailing letters
  description  VARCHAR(255) NOT NULL,
  unit         VARCHAR(12)  NOT NULL,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_mat_code (mat_code),
  FULLTEXT KEY ft_mat_desc (description)
) ENGINE=InnoDB;

CREATE TABLE stock_records (
  stock_record_id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  store_id        INT UNSIGNED NOT NULL,
  material_id     INT UNSIGNED NOT NULL,
  ser_no          INT UNSIGNED NULL,                 -- "Ser#" from the source sheet
  rack_bin        VARCHAR(40)  NOT NULL DEFAULT '',
  sort_order      INT UNSIGNED NOT NULL,             -- preserves source sheet order
  book_balance    DECIMAL(15,3) NOT NULL DEFAULT 0,
  unit_price      DECIMAL(15,2) NOT NULL DEFAULT 0,
  status          ENUM('ACTIVE','INACTIVE') NOT NULL DEFAULT 'ACTIVE',
  updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_stock_loc (store_id, material_id, rack_bin),
  KEY ix_stock_order (store_id, sort_order),
  CONSTRAINT fk_sr_store    FOREIGN KEY (store_id)    REFERENCES stores(store_id),
  CONSTRAINT fk_sr_material FOREIGN KEY (material_id) REFERENCES materials(material_id)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------- access control
CREATE TABLE roles (
  role_id      TINYINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  role_code    VARCHAR(30) NOT NULL,
  role_name    VARCHAR(60) NOT NULL,
  description  VARCHAR(255) NULL,
  UNIQUE KEY uq_role_code (role_code)
) ENGINE=InnoDB;

CREATE TABLE permissions (
  permission_id   SMALLINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  permission_code VARCHAR(50)  NOT NULL,
  module          VARCHAR(40)  NOT NULL,
  description     VARCHAR(255) NOT NULL,
  UNIQUE KEY uq_perm_code (permission_code)
) ENGINE=InnoDB;

CREATE TABLE role_permissions (
  role_id        TINYINT UNSIGNED  NOT NULL,
  permission_id  SMALLINT UNSIGNED NOT NULL,
  PRIMARY KEY (role_id, permission_id),
  CONSTRAINT fk_rp_role FOREIGN KEY (role_id) REFERENCES roles(role_id) ON DELETE CASCADE,
  CONSTRAINT fk_rp_perm FOREIGN KEY (permission_id) REFERENCES permissions(permission_id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE users (
  user_id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  role_id         TINYINT UNSIGNED NOT NULL,
  username        VARCHAR(50)  NOT NULL,
  full_name       VARCHAR(120) NOT NULL,
  designation     VARCHAR(120) NULL,
  phone           VARCHAR(30)  NULL,
  email           VARCHAR(120) NULL,                 -- optional; counters normally have none
  password_hash   VARCHAR(255) NOT NULL,
  is_temporary    TINYINT(1) NOT NULL DEFAULT 0,     -- temporary Counter accounts
  must_change_pw  TINYINT(1) NOT NULL DEFAULT 0,
  status          ENUM('ACTIVE','DISABLED','EXPIRED') NOT NULL DEFAULT 'ACTIVE',
  last_login_at   DATETIME NULL,
  created_by      INT UNSIGNED NULL,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_username (username),
  CONSTRAINT fk_user_role FOREIGN KEY (role_id) REFERENCES roles(role_id),
  CONSTRAINT fk_user_creator FOREIGN KEY (created_by) REFERENCES users(user_id)
) ENGINE=InnoDB;

-- which branches a person works at (Accountants, Branch and Stock Managers see only these)
CREATE TABLE user_locations (
  user_id      INT UNSIGNED NOT NULL,
  location_id  INT UNSIGNED NOT NULL,
  PRIMARY KEY (user_id, location_id),
  CONSTRAINT fk_ul_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
  CONSTRAINT fk_ul_loc  FOREIGN KEY (location_id) REFERENCES locations(location_id)
) ENGINE=InnoDB;

-- temporary credential validity windows (full history kept)
CREATE TABLE counter_credentials (
  credential_id  INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id        INT UNSIGNED NOT NULL,
  valid_from     DATETIME NOT NULL,
  valid_until    DATETIME NOT NULL,
  status         ENUM('ACTIVE','EXPIRED','REVOKED','SUPERSEDED') NOT NULL DEFAULT 'ACTIVE',
  issued_by      INT UNSIGNED NOT NULL,
  issued_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  closed_at      DATETIME NULL,
  KEY ix_cc_user (user_id, status),
  CONSTRAINT fk_cc_user   FOREIGN KEY (user_id)   REFERENCES users(user_id),
  CONSTRAINT fk_cc_issuer FOREIGN KEY (issued_by) REFERENCES users(user_id)
) ENGINE=InnoDB;

CREATE TABLE credential_resets (
  reset_id       INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id        INT UNSIGNED NOT NULL,              -- the Counter
  requested_by   INT UNSIGNED NOT NULL,              -- usually an Accountant
  reason         VARCHAR(255) NOT NULL,
  status         ENUM('PENDING','APPROVED','REJECTED') NOT NULL DEFAULT 'PENDING',
  requested_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  authorized_by  INT UNSIGNED NULL,                  -- Finance Manager or Head
  authorized_at  DATETIME NULL,
  remarks        VARCHAR(255) NULL,
  CONSTRAINT fk_cr_user FOREIGN KEY (user_id) REFERENCES users(user_id),
  CONSTRAINT fk_cr_req  FOREIGN KEY (requested_by) REFERENCES users(user_id),
  CONSTRAINT fk_cr_auth FOREIGN KEY (authorized_by) REFERENCES users(user_id)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------- stock counting
CREATE TABLE stock_count_sessions (
  session_id    INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  session_code  VARCHAR(40)  NOT NULL,
  session_name  VARCHAR(150) NOT NULL,
  location_id   INT UNSIGNED NOT NULL,
  status        ENUM('DRAFT','ACTIVE','REVIEW','CLOSED','CANCELLED') NOT NULL DEFAULT 'DRAFT',
  notes         TEXT NULL,
  scheduled_start_at DATETIME NULL,               -- planned counting start
  planned_end_at     DATETIME NULL,               -- planned completion
  accountant_id      INT UNSIGNED NULL,           -- responsible Accountant
  created_by    INT UNSIGNED NOT NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  started_at    DATETIME NULL,
  closed_at     DATETIME NULL,
  closed_by     INT UNSIGNED NULL,
  UNIQUE KEY uq_session_code (session_code),
  KEY ix_session_status (status),
  CONSTRAINT fk_ses_loc     FOREIGN KEY (location_id) REFERENCES locations(location_id),
  CONSTRAINT fk_ses_creator FOREIGN KEY (created_by)  REFERENCES users(user_id),
  CONSTRAINT fk_ses_closer  FOREIGN KEY (closed_by)   REFERENCES users(user_id),
  CONSTRAINT fk_ses_accountant FOREIGN KEY (accountant_id) REFERENCES users(user_id)
) ENGINE=InnoDB;

CREATE TABLE session_stores (
  session_id INT UNSIGNED NOT NULL,
  store_id   INT UNSIGNED NOT NULL,
  PRIMARY KEY (session_id, store_id),
  CONSTRAINT fk_ss_session FOREIGN KEY (session_id) REFERENCES stock_count_sessions(session_id) ON DELETE CASCADE,
  CONSTRAINT fk_ss_store   FOREIGN KEY (store_id)   REFERENCES stores(store_id)
) ENGINE=InnoDB;

CREATE TABLE session_items (
  session_item_id  INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  session_id       INT UNSIGNED NOT NULL,
  stock_record_id  INT UNSIGNED NOT NULL,
  seq_no           INT UNSIGNED NOT NULL,            -- copy of source order
  book_qty         DECIMAL(15,3) NOT NULL,           -- book balance snapshot at selection
  unit_price       DECIMAL(15,2) NOT NULL,
  item_status      ENUM('UNASSIGNED','ASSIGNED','COUNTED','DISCREPANCY','RECOUNT','PENDING_APPROVAL',
                        'VERIFIED','ADJUSTED') NOT NULL DEFAULT 'UNASSIGNED',
  attempts         TINYINT UNSIGNED NOT NULL DEFAULT 0,
  final_qty        DECIMAL(15,3) NULL,
  active_lock      INT UNSIGNED NULL,                -- = stock_record_id while session is open
  verified_by      INT UNSIGNED NULL,
  verified_at      DATETIME NULL,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_session_record (session_id, stock_record_id),
  UNIQUE KEY uq_active_lock (active_lock),           -- blocks two active stocktakes per record
  KEY ix_si_status (session_id, item_status),
  KEY ix_si_seq (session_id, seq_no),
  CONSTRAINT fk_si_session FOREIGN KEY (session_id)      REFERENCES stock_count_sessions(session_id),
  CONSTRAINT fk_si_record  FOREIGN KEY (stock_record_id) REFERENCES stock_records(stock_record_id),
  CONSTRAINT fk_si_verifier FOREIGN KEY (verified_by)    REFERENCES users(user_id)
) ENGINE=InnoDB;

CREATE TABLE count_assignments (
  assignment_id    INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  assignment_code  VARCHAR(40) NOT NULL,
  session_id       INT UNSIGNED NOT NULL,
  counter_id       INT UNSIGNED NOT NULL,
  assignment_type  ENUM('FIRST','RECOUNT') NOT NULL DEFAULT 'FIRST',
  title            VARCHAR(150) NULL,
  start_at         DATETIME NOT NULL,
  deadline_at      DATETIME NOT NULL,
  status           ENUM('SCHEDULED','ACTIVE','OVERDUE','SUBMITTED','CANCELLED') NOT NULL DEFAULT 'SCHEDULED',
  activated_at     DATETIME NULL,
  submitted_at     DATETIME NULL,
  reminder_sent_at DATETIME NULL,
  created_by       INT UNSIGNED NOT NULL,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_assignment_code (assignment_code),
  KEY ix_ca_status (status, start_at),
  KEY ix_ca_counter (counter_id, status),
  CONSTRAINT fk_ca_session FOREIGN KEY (session_id) REFERENCES stock_count_sessions(session_id),
  CONSTRAINT fk_ca_counter FOREIGN KEY (counter_id) REFERENCES users(user_id),
  CONSTRAINT fk_ca_creator FOREIGN KEY (created_by) REFERENCES users(user_id),
  CONSTRAINT chk_ca_window CHECK (deadline_at > start_at)
) ENGINE=InnoDB;

-- counter's working values (editable until the assignment is submitted)
CREATE TABLE assignment_items (
  assignment_item_id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  assignment_id      INT UNSIGNED NOT NULL,
  session_item_id    INT UNSIGNED NOT NULL,
  seq_no             INT UNSIGNED NOT NULL,
  draft_qty          DECIMAL(15,3) NULL,
  issue_note         VARCHAR(255) NULL,
  counted_at         DATETIME NULL,
  UNIQUE KEY uq_ai (assignment_id, session_item_id),
  KEY ix_ai_item (session_item_id),
  CONSTRAINT fk_ai_assignment FOREIGN KEY (assignment_id)   REFERENCES count_assignments(assignment_id),
  CONSTRAINT fk_ai_item       FOREIGN KEY (session_item_id) REFERENCES session_items(session_item_id)
) ENGINE=InnoDB;

-- official, immutable count results (1st count, 2nd count / recounts ...)
CREATE TABLE count_entries (
  count_id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  session_item_id  INT UNSIGNED NOT NULL,
  assignment_id    INT UNSIGNED NOT NULL,
  counter_id       INT UNSIGNED NOT NULL,
  attempt_no       TINYINT UNSIGNED NOT NULL,
  counted_qty      DECIMAL(15,3) NOT NULL,
  book_qty         DECIMAL(15,3) NOT NULL,
  short_qty        DECIMAL(15,3) AS (book_qty - counted_qty) STORED,   -- "Short"
  remarks          VARCHAR(255) NULL,
  submitted_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_attempt (session_item_id, attempt_no),
  CONSTRAINT fk_ce_item       FOREIGN KEY (session_item_id) REFERENCES session_items(session_item_id),
  CONSTRAINT fk_ce_assignment FOREIGN KEY (assignment_id)   REFERENCES count_assignments(assignment_id),
  CONSTRAINT fk_ce_counter    FOREIGN KEY (counter_id)      REFERENCES users(user_id)
) ENGINE=InnoDB;

CREATE TABLE recount_requests (
  recount_id      INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  session_item_id INT UNSIGNED NOT NULL,
  requested_by    INT UNSIGNED NOT NULL,
  reason          VARCHAR(255) NOT NULL,
  status          ENUM('PENDING','ASSIGNED','COMPLETED','CANCELLED') NOT NULL DEFAULT 'PENDING',
  assignment_id   INT UNSIGNED NULL,
  requested_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at    DATETIME NULL,
  KEY ix_rr_status (status),
  CONSTRAINT fk_rr_item  FOREIGN KEY (session_item_id) REFERENCES session_items(session_item_id),
  CONSTRAINT fk_rr_user  FOREIGN KEY (requested_by)    REFERENCES users(user_id),
  CONSTRAINT fk_rr_asg   FOREIGN KEY (assignment_id)   REFERENCES count_assignments(assignment_id)
) ENGINE=InnoDB;

CREATE TABLE discrepancies (
  discrepancy_id   INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  session_item_id  INT UNSIGNED NOT NULL,
  book_qty         DECIMAL(15,3) NOT NULL,
  counted_qty      DECIMAL(15,3) NOT NULL,
  difference       DECIMAL(15,3) AS (counted_qty - book_qty) STORED,
  unit_price       DECIMAL(15,2) NOT NULL,
  value_difference DECIMAL(17,2) AS (ROUND((counted_qty - book_qty) * unit_price, 2)) STORED,
  status           ENUM('OPEN','RECOUNT','PENDING_APPROVAL','RESOLVED') NOT NULL DEFAULT 'OPEN',
  resolution       ENUM('ACCEPT_BOOK','ADJUSTED','MATCHED_ON_RECOUNT') NULL,
  resolution_note  VARCHAR(500) NULL,
  resolved_by      INT UNSIGNED NULL,
  resolved_at      DATETIME NULL,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_disc_item (session_item_id),
  KEY ix_disc_status (status),
  CONSTRAINT fk_disc_item FOREIGN KEY (session_item_id) REFERENCES session_items(session_item_id),
  CONSTRAINT fk_disc_user FOREIGN KEY (resolved_by)     REFERENCES users(user_id)
) ENGINE=InnoDB;

-- official stock-adjustment approvals (Branch Manager decides)
CREATE TABLE approvals (
  approval_id     INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  approval_type   ENUM('STOCK_ADJUSTMENT') NOT NULL DEFAULT 'STOCK_ADJUSTMENT',
  discrepancy_id  INT UNSIGNED NOT NULL,
  location_id     INT UNSIGNED NOT NULL,
  previous_qty    DECIMAL(15,3) NOT NULL,
  proposed_qty    DECIMAL(15,3) NOT NULL,
  justification   VARCHAR(500) NOT NULL,
  requested_by    INT UNSIGNED NOT NULL,
  requested_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  decision        ENUM('PENDING','APPROVED','REJECTED') NOT NULL DEFAULT 'PENDING',
  decided_by      INT UNSIGNED NULL,
  decided_at      DATETIME NULL,
  remarks         VARCHAR(500) NULL,
  KEY ix_appr_decision (decision, location_id),
  CONSTRAINT fk_appr_disc FOREIGN KEY (discrepancy_id) REFERENCES discrepancies(discrepancy_id),
  CONSTRAINT fk_appr_loc  FOREIGN KEY (location_id)    REFERENCES locations(location_id),
  CONSTRAINT fk_appr_req  FOREIGN KEY (requested_by)   REFERENCES users(user_id),
  CONSTRAINT fk_appr_dec  FOREIGN KEY (decided_by)     REFERENCES users(user_id)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------- notifications & audit
CREATE TABLE notifications (
  notification_id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id         INT UNSIGNED NOT NULL,
  notif_type      VARCHAR(40)  NOT NULL,
  title           VARCHAR(150) NOT NULL,
  message         VARCHAR(500) NOT NULL,
  link            VARCHAR(255) NULL,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  read_at         DATETIME NULL,
  KEY ix_notif_user (user_id, read_at),
  CONSTRAINT fk_notif_user FOREIGN KEY (user_id) REFERENCES users(user_id)
) ENGINE=InnoDB;

CREATE TABLE audit_logs (
  audit_id     BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id      INT UNSIGNED NULL,                     -- NULL = system (scheduler)
  username     VARCHAR(50) NULL,                      -- denormalised: survives account expiry
  action       VARCHAR(60) NOT NULL,
  entity_type  VARCHAR(40) NULL,
  entity_id    VARCHAR(40) NULL,
  summary      VARCHAR(255) NOT NULL,
  details      JSON NULL,
  ip_address   VARCHAR(45) NULL,
  logged_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_audit_time (logged_at),
  KEY ix_audit_entity (entity_type, entity_id),
  KEY ix_audit_user (user_id)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------- document generation
CREATE TABLE document_requests (
  request_id     INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  requested_by   INT UNSIGNED NOT NULL,
  title          VARCHAR(150) NOT NULL,
  output_format  ENUM('XLSX','PDF') NOT NULL,
  file_name      VARCHAR(200) NOT NULL,
  item_count     INT UNSIGNED NOT NULL,
  filters        JSON NULL,
  requested_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_doc_user FOREIGN KEY (requested_by) REFERENCES users(user_id)
) ENGINE=InnoDB;

CREATE TABLE document_request_items (
  request_id      INT UNSIGNED NOT NULL,
  stock_record_id INT UNSIGNED NOT NULL,
  PRIMARY KEY (request_id, stock_record_id),
  CONSTRAINT fk_dri_req FOREIGN KEY (request_id) REFERENCES document_requests(request_id) ON DELETE CASCADE,
  CONSTRAINT fk_dri_sr  FOREIGN KEY (stock_record_id) REFERENCES stock_records(stock_record_id)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------- configuration
CREATE TABLE system_config (
  config_key    VARCHAR(60)  PRIMARY KEY,
  config_value  VARCHAR(255) NOT NULL,
  value_type    ENUM('INT','DECIMAL','BOOL','STRING') NOT NULL DEFAULT 'STRING',
  description   VARCHAR(255) NOT NULL,
  updated_by    INT UNSIGNED NULL,
  updated_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_cfg_user FOREIGN KEY (updated_by) REFERENCES users(user_id)
) ENGINE=InnoDB;

-- later changes (database/migrations/*.sql, applied once each by `npm run db:migrate`)
CREATE TABLE schema_migrations (
  name        VARCHAR(150) PRIMARY KEY,
  applied_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- ---------------------------------------------------------------- integrity triggers
DELIMITER $$
CREATE TRIGGER trg_audit_no_update BEFORE UPDATE ON audit_logs FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_logs is append-only';
END$$
CREATE TRIGGER trg_audit_no_delete BEFORE DELETE ON audit_logs FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_logs is append-only';
END$$
CREATE TRIGGER trg_count_no_update BEFORE UPDATE ON count_entries FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'count_entries are immutable';
END$$
CREATE TRIGGER trg_count_no_delete BEFORE DELETE ON count_entries FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'count_entries are immutable';
END$$
DELIMITER ;

-- ---------------------------------------------------------------- reference data
INSERT INTO roles (role_code, role_name, description) VALUES
 ('HEAD','Head (System Administrator)','System-wide administration, users, roles and configuration'),
 ('FINANCE_MANAGER','Finance Manager','Leads Finance operations: sessions, counters, recounts, discrepancies'),
 ('ACCOUNTANT','Accountant','Prepares sessions and assignments, reviews counts and requests recounts for the branches they work for'),
 ('COUNTER','Counter','Temporary account: counts assigned materials'),
 ('BRANCH_MANAGER','Branch Manager','Approves or rejects official stock adjustments and uploads material lists for their Plant/Branch'),
 ('STOCK_MANAGER','Stock Manager','Uploads each store''s material list and keeps material records and Rack & Bin locations up to date');

INSERT INTO permissions (permission_code, module, description) VALUES
 ('dashboard.view','Dashboard','View dashboard'),
 ('scope.all','Access','Access every location (company-wide scope)'),
 ('location.view','Organization','View plants, depots and stores'),
 ('location.manage','Organization','Create and edit plants, depots and stores'),
 ('user.manage','Users','Create and manage user accounts'),
 ('role.manage','Users','Edit role permissions'),
 ('material.view','Inventory','View inventory material list'),
 ('material.manage','Inventory','Add and edit stock records'),
 ('material.import','Inventory','Import material lists from Excel'),
 ('session.view','Counting','View stock-count sessions'),
 ('session.manage','Counting','Create sessions and select materials'),
 ('session.close','Counting','Close or cancel stock-count sessions'),
 ('assignment.manage','Counting','Create, schedule and change Counter assignments'),
 ('count.submit','Counting','Submit physical counts (Counter)'),
 ('count.review','Review','Verify submitted counts'),
 ('recount.manage','Review','Request and assign recounts'),
 ('discrepancy.view','Review','View discrepancies'),
 ('discrepancy.resolve','Review','Resolve discrepancies / propose adjustments'),
 ('adjustment.approve','Approval','Approve or reject official stock adjustments'),
 ('counter.issue','Counters','Issue, extend and revoke temporary Counter credentials'),
 ('counter.reset.request','Counters','Request a Counter password reset'),
 ('counter.reset.authorize','Counters','Authorize Counter password resets'),
 ('report.view','Reports','View and export reports'),
 ('audit.view','Audit','View the audit trail'),
 ('document.generate','Documents','Generate selected-item inventory documents'),
 ('config.manage','System','Change system configuration');

-- The System Administrator. The account is shared and has no personal name.
-- Password Cpstl@2026, which must be changed at the first sign-in (must_change_pw = 1).
INSERT INTO users (role_id, username, full_name, designation, password_hash, must_change_pw)
SELECT role_id, 'head', 'System Administrator', 'System Administrator',
       '$2b$10$62zPICQwS/4sIIG9H2riNO17HW8cVdRtqGPgfAdhCabjvM4N32sQ.', 1
  FROM roles WHERE role_code = 'HEAD';

-- role -> permission matrix
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.role_id, p.permission_id FROM roles r JOIN permissions p
WHERE (r.role_code = 'HEAD' AND p.permission_code <> 'count.submit')
   OR (r.role_code = 'FINANCE_MANAGER' AND p.permission_code IN (
        'dashboard.view','scope.all','location.view','material.view','material.manage','material.import',
        'session.view','session.manage','session.close','assignment.manage','count.review','recount.manage',
        'discrepancy.view','discrepancy.resolve','counter.issue','counter.reset.request','counter.reset.authorize',
        'report.view','audit.view','document.generate'))
   OR (r.role_code = 'ACCOUNTANT' AND p.permission_code IN (
        'dashboard.view','location.view','material.view','material.import',
        'session.view','session.manage','assignment.manage','count.review','recount.manage',
        'discrepancy.view','discrepancy.resolve','counter.issue','counter.reset.request',
        'report.view','document.generate'))
   OR (r.role_code = 'COUNTER' AND p.permission_code IN ('count.submit'))
   OR (r.role_code = 'BRANCH_MANAGER' AND p.permission_code IN (
        'dashboard.view','location.view','material.view','material.import','session.view','discrepancy.view',
        'adjustment.approve','report.view','document.generate'))
   OR (r.role_code = 'STOCK_MANAGER' AND p.permission_code IN (
        'dashboard.view','location.view','material.view','material.manage','material.import','session.view','document.generate'));

INSERT INTO system_config (config_key, config_value, value_type, description) VALUES
 ('max_count_attempts','3','INT','Maximum count attempts per item (1st count plus recounts)'),
 ('counter_default_validity_hours','12','INT','Default validity of a newly issued Counter credential (hours)'),
 ('deadline_reminder_minutes','60','INT','Send a reminder this many minutes before an assignment deadline'),
 ('variance_tolerance_pct','0','DECIMAL','Variance % treated as a match (0 = exact match required)'),
 ('close_requires_all_resolved','true','BOOL','A session can only close when all items are verified/resolved'),
 ('blind_count','true','BOOL','Hide book balance from Counters while counting'),
 ('organization_name','Ceylon Petroleum Storage Terminals Limited','STRING','Organization name printed on documents'),
 ('default_password','Cpstl@2027','STRING','Starting password for new accounts and password resets');
