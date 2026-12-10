import io
import json
import os
import unittest
from unittest.mock import patch

import brightdata as bd


class FakeResponse(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()
        return False


def opener_returning(payload):
    def opener(request, timeout=None):
        opener.last = request
        return FakeResponse(json.dumps(payload).encode())
    return opener


class BrightDataTests(unittest.TestCase):
    def setUp(self):
        self.env = patch.dict(os.environ, {
            "BRIGHTDATA_API_TOKEN": "test-token",
            "BRIGHTDATA_SERP_ZONE": "serp-test",
            "BRIGHTDATA_UNLOCKER_ZONE": "unlocker-test",
        })
        self.env.start()
        self.addCleanup(self.env.stop)

    def test_search_normalizes_results(self):
        payload = {"organic": [
            {"title": "Cafe signs lease", "link": "https://news.example/1",
             "description": "Coming soon"},
            {"title": "No link here"},
            {"name": "Listing", "url": "https://yelp.example/2", "snippet": "Opens Friday"},
        ]}
        opener = opener_returning(payload)
        found = bd.search("403 Irving San Francisco", opener)
        self.assertEqual([item["url"] for item in found],
                         ["https://news.example/1", "https://yelp.example/2"])
        self.assertEqual(found[0]["snippet"], "Coming soon")
        self.assertEqual(found[1]["title"], "Listing")
        sent = json.loads(opener.last.data)
        self.assertEqual(sent["zone"], "serp-test")
        self.assertIn("brd_json", sent["url"])

    def test_enrich_dedupes_across_queries(self):
        payload = {"organic": [{"title": "Story", "link": "https://news.example/1"}]}
        result = bd.enrich("403 Irving", "San Francisco", "Add coffee shop",
                           opener_returning(payload))
        self.assertEqual(len(result["sources"]), 1)
        self.assertEqual(result["address"], "403 Irving, San Francisco")

    def test_unconfigured_raises_clear_error(self):
        with patch.dict(os.environ, {}, clear=True):
            self.assertFalse(bd.configured())
            with self.assertRaises(bd.BrightDataError):
                bd.search("anything", opener_returning([]))

    def test_missing_zone_raises_clear_error(self):
        with patch.dict(os.environ, {"BRIGHTDATA_API_TOKEN": "test-token"}, clear=True):
            with self.assertRaises(bd.BrightDataError):
                bd.search("anything", opener_returning([]))


if __name__ == "__main__":
    unittest.main()
