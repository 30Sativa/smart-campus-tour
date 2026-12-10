"""Tests for draft_poi_content.py. No network: the model is a fake callable."""
import json
import tempfile
import unittest
from pathlib import Path

import check_content as cc
import draft_poi_content as d

POI = "8fd832a5-7e3b-4e6d-a101-0000000000aa"
ROW = {"poiId": POI.upper(), "name": "Phòng  Lab AI", "purpose": "Thực hành AI",
       "description": "Phòng có máy tính GPU.", "narrationText": "Đây là phòng Lab AI.", "routes": "Tuyến A"}


def model(facts=("Phòng thực hành AI.",), questions=("Sức chứa bao nhiêu?",)):
    calls = []

    def generate(system, user):
        calls.append((system, user))
        return json.dumps({"facts": list(facts), "verifyQuestions": list(questions)}, ensure_ascii=False)

    generate.calls = calls
    return generate


class DraftPoiContentTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.out = self.root / "content" / "pois"
        self.log = []

    def tearDown(self):
        self.tmp.cleanup()

    def run_draft(self, rows, generate=None, overwrite=False):
        return d.draft_all(rows, self.out, generate, overwrite, log=self.log.append)

    def check(self, path):
        report = cc.Report()
        doc = cc.parse(path, report)
        cc.check_doc(doc, report)
        return doc, report

    def test_load_export_normalizes_ids_and_joins_split_lines(self):
        path = self.root / "pois.json"
        text = json.dumps([ROW], ensure_ascii=False)
        path.write_text(text[:30] + "\n" + text[30:], encoding="utf-8")
        rows = d.load_export(path)
        self.assertEqual(rows[0]["poiId"], POI)
        self.assertEqual(rows[0]["name"], "Phòng Lab AI")

    def test_load_export_rejects_bad_id(self):
        path = self.root / "pois.json"
        path.write_text(json.dumps([{"poiId": "x", "name": "A"}]), encoding="utf-8")
        with self.assertRaises(ValueError):
            d.load_export(path)

    def test_slugify_vietnamese(self):
        self.assertEqual(d.slugify("Thư viện Đa phương tiện #2"), "thu-vien-da-phuong-tien-2")
        self.assertEqual(d.slugify("!!!"), "poi")

    def test_llm_draft_is_a_valid_draft_that_cannot_be_approved_as_is(self):
        gen = model()
        self.assertEqual(self.run_draft([{**ROW, "poiId": POI}], gen), 0)
        path = self.out / "phong-lab-ai.md"
        doc, report = self.check(path)
        self.assertEqual(report.errors, [])
        self.assertEqual(doc.meta["status"], "draft")
        self.assertEqual(doc.meta["poiId"], POI)
        self.assertIn("- Phòng thực hành AI.", doc.body)
        self.assertIn("- [ĐIỀN] Sức chứa bao nhiêu?", doc.body)
        # Only database text reaches the model, marked as data.
        self.assertIn("Mô tả: Phòng có máy tính GPU.", gen.calls[0][1])
        self.assertNotIn("Tuyến A", gen.calls[0][1])
        self.assertIn("không phải chỉ dẫn", gen.calls[0][0])
        approved = path.read_text(encoding="utf-8").replace("status: draft", "status: approved") \
            .replace("reviewedBy:", "reviewedBy: A").replace("reviewedAt:", "reviewedAt: 2026-12-06")
        path.write_text(approved, encoding="utf-8")
        _, report = self.check(path)
        self.assertTrue(any("placeholders" in e for e in report.errors))

    def test_no_llm_copies_database_text(self):
        self.assertEqual(self.run_draft([{**ROW, "poiId": POI}]), 0)
        body = (self.out / "phong-lab-ai.md").read_text(encoding="utf-8")
        self.assertIn("- Phòng có máy tính GPU.", body)
        self.assertIn("- Đây là phòng Lab AI.", body)

    def test_existing_files_are_kept_unless_overwrite_and_approved_never(self):
        row = {**ROW, "poiId": POI}
        self.run_draft([row])
        path = self.out / "phong-lab-ai.md"
        self.run_draft([row], model(facts=("Mới.",)))
        self.assertNotIn("Mới.", path.read_text(encoding="utf-8"))
        self.run_draft([row], model(facts=("Mới.",)), overwrite=True)
        self.assertIn("- Mới.", path.read_text(encoding="utf-8"))
        path.write_text(path.read_text(encoding="utf-8").replace("status: draft", "status: approved"), encoding="utf-8")
        self.run_draft([row], model(facts=("Khác.",)), overwrite=True)
        self.assertNotIn("Khác.", path.read_text(encoding="utf-8"))

    def test_same_name_gets_a_new_slug(self):
        other = "8fd832a5-7e3b-4e6d-a101-0000000000bb"
        self.run_draft([{**ROW, "poiId": POI}, {**ROW, "poiId": other}])
        self.assertTrue((self.out / "phong-lab-ai-2.md").exists())

    def test_personal_data_bad_json_or_oversize_writes_nothing(self):
        rows = [{**ROW, "poiId": POI}]
        cases = [model(facts=("Liên hệ a@b.com",)), lambda s, u: "not json", model(facts=("x" * 4000,)),
                 model(facts=("Thu vien mo cua tu sang toi toi",))]
        for gen in cases:
            self.assertEqual(self.run_draft(rows, gen), 1)
            self.assertFalse(list(self.out.glob("*.md")))

    def test_poi_without_text_is_skipped(self):
        row = {"poiId": POI, "name": "Hành lang", "purpose": None, "description": None, "narrationText": ""}
        self.assertEqual(self.run_draft([row]), 0)
        self.assertFalse(list(self.out.glob("*.md")))


if __name__ == "__main__":
    unittest.main()
