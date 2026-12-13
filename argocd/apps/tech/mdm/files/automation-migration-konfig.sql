BEGIN;

SET LOCAL ROLE nanomdm;

CREATE TABLE IF NOT EXISTS automation.ipad_config (
    key             text PRIMARY KEY,
    name            text NOT NULL UNIQUE,
    shutdown_weekly boolean NOT NULL DEFAULT false
);

ALTER TABLE automation.ipad_group
    ADD COLUMN IF NOT EXISTS config_key text REFERENCES automation.ipad_config (key) ON UPDATE CASCADE ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS automation.config_profile (
    config_key   text NOT NULL REFERENCES automation.ipad_config (key) ON UPDATE CASCADE ON DELETE CASCADE,
    profile_name text NOT NULL REFERENCES automation.profile_state (name) ON UPDATE CASCADE ON DELETE CASCADE,
    PRIMARY KEY (config_key, profile_name)
);

CREATE TABLE IF NOT EXISTS automation.config_app (
    config_key text NOT NULL REFERENCES automation.ipad_config (key) ON UPDATE CASCADE ON DELETE CASCADE,
    adam_id    text NOT NULL REFERENCES automation.app_catalog (adam_id) ON UPDATE CASCADE ON DELETE CASCADE,
    PRIMARY KEY (config_key, adam_id)
);

CREATE OR REPLACE VIEW automation.enrollment_config AS
SELECT e.id AS enrollment_id, d.serial_number, c.key AS config_key, c.name AS config_name
FROM public.enrollments e
JOIN public.devices d ON d.id = e.device_id
JOIN automation.ipad i ON i.serial_number = d.serial_number AND i.enabled
JOIN automation.ipad_group g ON g.key = i.group_key
JOIN automation.ipad_config c ON c.key = g.config_key
WHERE e.type = 'Device' AND e.enabled;

CREATE OR REPLACE VIEW automation.enrollment_profile AS
SELECT ec.enrollment_id, ec.serial_number, ec.config_key, cp.profile_name
FROM automation.enrollment_config ec
JOIN automation.config_profile cp ON cp.config_key = ec.config_key;

GRANT SELECT, INSERT, UPDATE, DELETE ON automation.ipad_config, automation.config_profile, automation.config_app TO mdmauto;
GRANT SELECT ON automation.enrollment_config, automation.enrollment_profile TO mdmauto;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM automation.setting WHERE key = 'konfig_ebene_angelegt') THEN
    INSERT INTO automation.ipad_config (key, name, shutdown_weekly)
    VALUES ('ausbildung-schwimmtraining', 'Ausbildung-Schwimmtraining', true),
           ('small-config', 'Small Config', false)
    ON CONFLICT (key) DO NOTHING;
    UPDATE automation.ipad_group SET config_key = 'ausbildung-schwimmtraining' WHERE config_key IS NULL;
    INSERT INTO automation.ipad_group (key, name, config_key)
    VALUES ('small-config-ipads', 'Small Config iPads', 'small-config')
    ON CONFLICT (key) DO NOTHING;
    INSERT INTO automation.config_profile (config_key, profile_name)
    SELECT 'ausbildung-schwimmtraining', name FROM automation.profile_state
    ON CONFLICT DO NOTHING;
    INSERT INTO automation.config_app (config_key, adam_id)
    SELECT 'ausbildung-schwimmtraining', adam_id FROM automation.app_catalog
    WHERE adam_id IN ('1659881569', '1625396347', '1137397744', '1257222717')
    ON CONFLICT DO NOTHING;
    INSERT INTO automation.setting (key, value) VALUES ('konfig_ebene_angelegt', now()::text);
  END IF;
END
$$;

COMMIT;
