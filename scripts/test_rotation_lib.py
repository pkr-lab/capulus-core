import datetime
import unittest

import rotation_lib as lib


class YamlValue(unittest.TestCase):
    TEXT = 'secrets:\n  enabled: true\n  encryptedData:\n    API_TOKEN: "alt"\n    ISC_PASSWORD: "bleibt"\nother:\n  API_TOKEN: "bleibt"\n'

    def test_replaces_only_the_addressed_leaf(self):
        result = lib.set_yaml_value(self.TEXT, "secrets/encryptedData/API_TOKEN", "neu")
        self.assertEqual(result, self.TEXT.replace('API_TOKEN: "alt"', 'API_TOKEN: "neu"'))

    def test_missing_path_fails(self):
        with self.assertRaises(lib.RotationError):
            lib.set_yaml_value(self.TEXT, "secrets/encryptedData/FEHLT", "neu")


class Vault(unittest.TestCase):
    TEXT = "a: 1\ntoken: !vault |\n  $ANSIBLE_VAULT;1.1;AES256\n  1111\n  2222\nb: 2\nnested:\n  semaphore_vault_password: !vault |\n    $ANSIBLE_VAULT;1.1;AES256\n    3333\n"

    def test_set_and_get_keep_neighbours(self):
        result = lib.set_vault_value(self.TEXT, "token", "$ANSIBLE_VAULT;1.1;AES256\n9999\n")
        self.assertIn("a: 1\ntoken: !vault |\n  $ANSIBLE_VAULT;1.1;AES256\n  9999\nb: 2\n", result)
        self.assertEqual(lib.get_vault_value(result, "token"), "$ANSIBLE_VAULT;1.1;AES256\n9999\n")

    def test_rekey_touches_every_block_and_overrides_one(self):
        result, count = lib.rekey_text(self.TEXT, lambda c: "klar", lambda p: f"neu-{p}", {"semaphore_vault_password": "pw"})
        self.assertEqual(count, 2)
        self.assertIn("token: !vault |\n  neu-klar\nb: 2\n", result)
        self.assertIn("  semaphore_vault_password: !vault |\n    neu-pw\n", result)


class Register(unittest.TestCase):
    TEXT = '- id: a\n  issued: null\n  expires: null\n\n- id: b\n  issued: "2026-01-01"\n  expires: null\n'

    def test_writes_dates_of_one_entry_only(self):
        result = lib.set_register_dates(self.TEXT, "a", datetime.date(2027, 1, 2), datetime.date(2028, 1, 2))
        self.assertEqual(result, self.TEXT.replace("issued: null\n  expires: null\n\n", 'issued: "2027-01-02"\n  expires: "2028-01-02"\n\n'))


class Entry(unittest.TestCase):
    def entry(self, **value):
        return {"id": "a", "rotate": {"block": 2, "values": [{"id": "token", **value}]}}

    def test_cluster_access_only_for_generated_values_with_live_target(self):
        seal, live = {"seal": "f#a", "secret": "n/s/k"}, {"n8n": "id#value"}
        self.assertTrue(lib.reads_cluster(self.entry(gen="hex32", to=[seal, live])))
        self.assertFalse(lib.reads_cluster(self.entry(ask="x", to=[seal, live])))
        self.assertFalse(lib.reads_cluster(self.entry(gen="hex32", to=[seal])))

    def test_invalid_specs_are_reported(self):
        self.assertEqual(lib.validate_entry({"id": "a"}, None), ["a: rotate fehlt"])
        self.assertTrue(lib.validate_entry(self.entry(gen="hex32", ask="x"), None))
        self.assertTrue(lib.validate_entry(self.entry(gen="hex32", to=[{"n8n": "id#value"}]), None))
        with self.assertRaises(lib.RotationError):
            lib.parse_target({})

    def test_default_expiry(self):
        self.assertEqual(lib.default_expiry(datetime.date(2027, 1, 1), 90), datetime.date(2027, 4, 1))


class Render(unittest.TestCase):
    def test_unknown_placeholder_fails(self):
        with self.assertRaises(lib.RotationError):
            lib.render("Bearer {x}", {})


if __name__ == "__main__":
    unittest.main()
