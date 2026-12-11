-- One shared starting password for new accounts and password resets (editable in Settings).
INSERT IGNORE INTO system_config (config_key, config_value, value_type, description)
VALUES ('default_password', 'Cpstl@2027', 'STRING', 'Starting password for new accounts and password resets');
