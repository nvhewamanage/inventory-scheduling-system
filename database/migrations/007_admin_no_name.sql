-- The System Administrator (Head) account is shared and carries no personal name.
-- Every screen, report and log reads the name from users.full_name, so this one
-- change shows "System Administrator" everywhere, including past records.
UPDATE users u
  JOIN roles r ON r.role_id = u.role_id
   SET u.full_name = 'System Administrator'
 WHERE r.role_code = 'HEAD';
