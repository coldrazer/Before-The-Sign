import datetime as dt
import sqlite3
import unittest
from unittest.mock import patch

import city_server as city


class CityIndexTests(unittest.TestCase):
    def test_window_replacement_and_search(self):
        db = sqlite3.connect(":memory:")
        self.addCleanup(db.close)
        db.executescript(city.SCHEMA)
        row = ("42", city.CITY, "P-1", "403 Irving", "2026-11-01", "Alteration",
               "Add coffee shop", 1, "")
        today = dt.date(2026, 12, 9)
        with patch.object(city, "san_francisco", return_value=[row,row]) as feed:
            city.refresh(db, today)
            feed.assert_called_once_with(city.CITY, "2026-09-11", "2026-12-09")
        saved = city.result(db)
        self.assertEqual(len(saved["records"]), 1)
        self.assertEqual(city.result(db, "cafes irv"), saved)
        with patch.object(city, "san_francisco", side_effect=TimeoutError):
            with self.assertRaises(TimeoutError):
                city.refresh(db, today)
        self.assertEqual(city.result(db), saved)
        with patch.object(city, "san_francisco", return_value=[]):
            city.refresh(db, today)
        self.assertEqual(city.result(db, "coffee")["records"], [])
