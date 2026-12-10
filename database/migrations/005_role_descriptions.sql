-- Role descriptions follow who uploads material lists (see 003 and 004).
UPDATE roles SET description = 'Approves or rejects official stock adjustments and uploads material lists for their Plant/Branch'
 WHERE role_code = 'BRANCH_MANAGER';
UPDATE roles SET description = 'Uploads each store''s material list and keeps material records and Rack & Bin locations up to date'
 WHERE role_code = 'STOCK_MANAGER';
