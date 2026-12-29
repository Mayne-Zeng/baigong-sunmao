"""Regression checks for the catalog itself. Does not touch the working tree."""
import importlib.util
import json
from pathlib import Path
import shutil
import tempfile
import unittest

spec = importlib.util.spec_from_file_location("catalog", Path(__file__).with_name("check-problems.py"))
catalog = importlib.util.module_from_spec(spec)
spec.loader.exec_module(catalog)


class CatalogTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.source = Path(folder.name) / "definitions"
        shutil.copytree(catalog.SOURCE, self.source)
        self.wire = Path(folder.name) / "http.json"
        shutil.copyfile(catalog.FRONT / "mock/http.json", self.wire)

    def build(self):
        return dict(catalog.artifacts(self.source, self.wire))

    def test_duplicate_across_domains(self):
        (self.source / "other.json").write_text((self.source / "identity.json").read_text())
        with self.assertRaisesRegex(ValueError, "duplicate code"):
            self.build()

    def test_missing_recovery(self):
        path = self.source / "common.json"
        rows = catalog.read(path)
        rows[0]["recovery"] = ""
        path.write_text(json.dumps(rows))
        with self.assertRaisesRegex(ValueError, "invalid recovery"):
            self.build()

    def test_mistyped_action(self):
        path = self.source / "identity.json"
        rows = catalog.read(path)
        rows[0]["action"] = "autoresend"
        path.write_text(json.dumps(rows))
        with self.assertRaisesRegex(ValueError, "unknown category or action"):
            self.build()

    def test_undeclared_operation_code(self):
        path = self.source / "operations.json"
        data = catalog.read(path)
        data["operations"]["changePassword"].append("UNREGISTERED")
        path.write_text(json.dumps(data))
        with self.assertRaisesRegex(ValueError, "invalid codes for changePassword"):
            self.build()

    def test_actual_operation_boundaries(self):
        active = {k for k, v in catalog.definitions(self.source).items() if v["stage"] in ("M01", "M02", "M03")}
        real, demo = catalog.bindings(self.source, active)
        self.assertIn("SOURCE_CONFLICT", real["addLocation"])
        self.assertIn("FILE_REJECTED", real["stageFile"])
        self.assertNotIn("KEY_CONFLICT", real["searchAssets"])
        self.assertIn("VERSION_CHANGED", real["decide"])
        self.assertIn("PARENT_INVALID", real["createEdition"])
        self.assertIn("OVERLAP", real["createProduct"])
        self.assertNotIn("OVERLAP", real["startIntake"])
        self.assertIn("ROLE_CONFIRMATION_REQUIRED", real["restrict"])
        for op in ("editAccount", "deleteAccount", "workspaceConfig"):
            self.assertIn("KEY_CONFLICT", demo[op])
            self.assertNotIn("KEY_CONFLICT", real[op])

    def test_registration_and_drift(self):
        good = self.build()
        self.assertEqual(good[self.wire], self.wire.read_text())
        self.assertIn('PASSWORD_REUSED', catalog.read(self.wire)["routes"]["changePassword"]["errors"])
        self.assertNotIn('PASSWORD_REUSED', catalog.read(self.wire)["routes"]["login"]["errors"])
        self.wire.write_text(self.wire.read_text().replace('"PASSWORD_REUSED",', '', 1))
        self.assertNotEqual(self.build()[self.wire], self.wire.read_text())


if __name__ == "__main__":
    unittest.main()
