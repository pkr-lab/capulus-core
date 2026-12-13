BEGIN;

ALTER TABLE automation.app_catalog ADD COLUMN IF NOT EXISTS standard boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS automation.ipad_app (
    serial_number text NOT NULL,
    adam_id       text NOT NULL REFERENCES automation.app_catalog (adam_id) ON UPDATE CASCADE ON DELETE CASCADE,
    added_at      timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (serial_number, adam_id)
);

CREATE TABLE IF NOT EXISTS automation.ipad_app_ist (
    enrollment_id text NOT NULL,
    bundle_id     text NOT NULL,
    name          text NOT NULL,
    version       text,
    seen_at       timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (enrollment_id, bundle_id)
);

INSERT INTO automation.setting (key, value) VALUES ('abgleich_entfernen', 'nein') ON CONFLICT (key) DO NOTHING;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM automation.setting WHERE key = 'abgleich_standard_gesetzt') THEN
    UPDATE automation.app_catalog SET standard = true WHERE bundle_id IN ('app.dlrg.trainer', 'io.heckel.ntfy', 'com.8bit.bitwarden', 'com.mattermost.rn');
    INSERT INTO automation.setting (key, value) VALUES ('abgleich_standard_gesetzt', 'ja');
  END IF;
END
$$;

COMMIT;
