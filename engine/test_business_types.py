import unittest
from business_types import classify

class BusinessTypes(unittest.TestCase):
    def test_store_types(self):
        for description, category in [("new café","cafe"),("chai/coffee counter","cafe"),("retail boutique","retail"),("computer store","tech"),("cell phone shop","tech"),("new bakery","bakery"),("grocery store","grocery"),("hair salon","beauty")]:
            with self.subTest(description=description):
                self.assertIn(category,classify(description))

    def test_former_use_and_unrelated_technology(self):
        self.assertEqual(classify("change of use from retail to restaurant space"),["restaurant"])
        self.assertEqual(classify("existing cafe converted into an electronics store"),["retail","tech"])
        self.assertEqual(classify("office computer network and electrical equipment"),[])
        self.assertEqual(classify("employee cafeteria"),[])
        self.assertIn("cafe",classify("reduce odors from tenant space le petit cafe to the building"))
