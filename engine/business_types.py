"""Conservative business-use tags for the public permit index."""
import json
from pathlib import Path
import re
import unicodedata

# Display labels and common query synonyms are exported along with the index.
TYPES = {
    "cafe": ("Cafés & coffee shops", ["cafe", "cafes", "coffee shop", "coffee shops", "coffeehouse", "coffee", "espresso"]),
    "retail": ("Retail shops", ["retail", "retail shop", "retail shops", "retail stores", "retail store"]),
    "tech": ("Tech & electronics stores", ["tech store", "tech stores", "tech shop", "tech shops", "electronics", "electronics stores", "computer store", "phone store"]),
    "restaurant": ("Restaurants", ["restaurant", "restaurants", "dining"]),
    "bakery": ("Bakeries", ["bakery", "bakeries", "bake shop"]),
    "grocery": ("Grocery & convenience stores", ["grocery", "groceries", "grocery stores", "supermarket", "convenience store"]),
    "beauty": ("Salons & barbershops", ["salon", "salons", "barber", "barbershop", "barbershops"]),
}
RULES = json.loads((Path(__file__).resolve().parents[1] / "business-rules.json").read_text())


def classify(description):
    text = unicodedata.normalize("NFKD", description or "").encode("ascii","ignore").decode().lower()
    # Keep the destination of explicit conversions and discard named former tenants.
    for pattern in RULES["remove"]:
        text = re.sub(pattern, " ", text)
    tags = {key for key, pattern in RULES["patterns"].items() if re.search(pattern,text)}
    if tags & {"tech", "grocery"}:
        tags.add("retail")
    return [key for key in TYPES if key in tags]
