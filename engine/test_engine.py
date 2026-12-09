import os
import unittest
from unittest.mock import patch
import permits


class RegionalFeedTests(unittest.TestCase):
    def test_pages_and_exact_california_match(self):
        calls = []
        def respond(url, args, headers):
            calls.append((url, dict(args)))
            if url.endswith("counties/search"):
                return {"items":[{"state":"TX","name":"Marin County","geo_id":"wrong"},
                                 {"state":"CA","name":"Marin County, CA","geo_id":"right"}]}
            next_page = "cursor" in args
            return {"items":[{"id":"b" if next_page else "a","number":"P","address":{"city":"Sausalito"}}],
                    "next_cursor":None if next_page else "next"}
        with patch.dict(os.environ,SHOVELS_API_KEY="fixture"), patch.object(permits,"get",respond):
            rows=list(permits.regional("Marin","2025-01-01","2025-12-31"))
        self.assertEqual([r[0] for r in rows],["a","b"])
        self.assertEqual(calls[1][1]["geo_id"],"right")
        self.assertEqual(calls[2][1]["cursor"],"next")
        self.assertNotIn("permit_q",calls[1][1])
        self.assertIn("id=b",rows[-1][-1])

    def test_missing_key(self):
        with patch.dict(os.environ,{},clear=True),self.assertRaisesRegex(ValueError,"SHOVELS_API_KEY"):
            list(permits.regional("Napa","2025-01-01","2025-01-31"))

    def test_repeated_cursor_fails(self):
        replies=[{"items":[{"state":"CA","name":"Sonoma","geo_id":"abc"}]},
                 {"items":[],"next_cursor":"again"},{"items":[],"next_cursor":"again"}]
        with patch.dict(os.environ,SHOVELS_API_KEY="fixture"),patch.object(permits,"get",side_effect=replies):
            with self.assertRaisesRegex(ValueError,"Repeated"):
                list(permits.regional("Sonoma","2025-01-01","2025-12-31"))

if __name__=="__main__":
    unittest.main()
