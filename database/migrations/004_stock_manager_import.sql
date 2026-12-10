-- Material lists are uploaded by Stock Managers (and Branch Managers), not by Accountants.
DELETE rp FROM role_permissions rp
  JOIN roles r ON r.role_id = rp.role_id
  JOIN permissions p ON p.permission_id = rp.permission_id
 WHERE r.role_code = 'ACCOUNTANT' AND p.permission_code = 'material.import';

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.role_id, p.permission_id
  FROM roles r JOIN permissions p
 WHERE r.role_code = 'STOCK_MANAGER' AND p.permission_code = 'material.import';
