"""Export public-feed rows to the static explorer; the licensed feed stays local."""
import argparse
import json
import sqlite3
from business_types import TYPES, classify
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("database", type=Path)
parser.add_argument("destination", type=Path)
args = parser.parse_args()
with sqlite3.connect(args.database.resolve().as_uri()+"?mode=ro", uri=True) as db:
    rows = db.execute("""SELECT source,county,jurisdiction,number,address,date,type,id FROM records
                         WHERE source IN ('housing','sf') ORDER BY date DESC,county,id""").fetchall()
    business_tags = {}
    for source, rid, description in db.execute(
            "SELECT source,id,description FROM records WHERE source IN ('housing','sf')"):
        tags = classify(description)
        if tags:
            business_tags[f"{source}:{rid}"] = tags
    coverage = db.execute("""SELECT source,county,start,end,status,rows_received,checked FROM runs
                             WHERE source IN ('housing','sf') ORDER BY county,start""").fetchall()
payload = json.dumps({"records":rows,"coverage":coverage,"businessTypes":TYPES,"businessTags":business_tags},separators=(",",":"))
tmp = args.destination.with_suffix(".tmp")
tmp.write_text("const snapshot="+payload+";\n",encoding="utf-8")
tmp.replace(args.destination)
