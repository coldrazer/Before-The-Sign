"""Conservative business-use tags for the public permit index."""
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
PATTERNS = {
    "cafe": r"\b(?:cafe(?!teria)\b|coffee\s*(?:shop|house|bar|counter)|espresso (?:bar|shop))",
    "retail": r"\b(?:retail(?:er|ing)?|boutique|clothing (?:store|shop))\b",
    "tech": r"\b(?:(?:tech(?:nology)?|electronics?|computer|mobile phone|cell phone|smartphone)\s+(?:retail(?:er)?|store|shop)|(?:retail (?:sales|store) (?:of|for) )electronics)\b",
    "restaurant": r"\b(?:restaurant|pizzeria|bistro|eatery|taqueria|diner)s?\b",
    "bakery": r"\b(?:bakery|bakeries|bake shop|patisserie)\b",
    "grocery": r"\b(?:grocery|supermarket|convenience store|food market)\b",
    "beauty": r"\b(?:salon|barber\s*shop|hairdress(?:er|ing))\b",
}


def classify(description):
    text = unicodedata.normalize("NFKD", description or "").encode("ascii","ignore").decode().lower()
    # Keep the destination of explicit conversions and discard named former tenants.
    text = re.sub(r"\b(?:change of use|change of occupancy|convert(?:ing)?|conversion of)\s+(?:from\s+)?[^.;]{1,110}?\s+(?:in)?to\s+", " ", text)
    text = re.sub(r"\b[^.;]{1,100}?\s+(?:converted|changed)\s+(?:in)?to\s+", " ", text)
    text = re.sub(r"\b(?:former(?:ly)?|previously)\s+[^.;,)]+", " ", text)
    tags = {key for key, pattern in PATTERNS.items() if re.search(pattern,text)}
    if tags & {"tech", "grocery"}:
        tags.add("retail")
    return [key for key in TYPES if key in tags]
