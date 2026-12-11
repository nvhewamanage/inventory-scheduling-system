-- Accountants see only the branches they are linked to (user_locations): stock counts, Counter assignments,
-- reviews, discrepancies, reports, dashboard and the material list. Link each Accountant to their branches
-- under Staff accounts before applying this; one with no branch sees nothing.
DELETE rp FROM role_permissions rp
  JOIN roles r ON r.role_id = rp.role_id
  JOIN permissions p ON p.permission_id = rp.permission_id
 WHERE r.role_code = 'ACCOUNTANT' AND p.permission_code = 'scope.all';

UPDATE roles SET description = 'Prepares sessions and assignments, reviews counts and requests recounts for the branches they work for'
 WHERE role_code = 'ACCOUNTANT';
