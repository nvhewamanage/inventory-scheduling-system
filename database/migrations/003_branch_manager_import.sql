-- Branch Managers upload the material list (Excel) of the stores in their own branch.
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.role_id, p.permission_id
  FROM roles r JOIN permissions p
 WHERE r.role_code = 'BRANCH_MANAGER' AND p.permission_code = 'material.import';
