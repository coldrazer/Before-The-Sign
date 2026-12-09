"""Search Before the Sign Goes Up. stdin / stdout are one JSON object each."""
import datetime
import json
import os
from pathlib import Path
import sqlite3
import sys
from urllib.parse import urlencode

from permits import COUNTIES, RESOURCE, HCD, SF

ASSETS = Path(__file__).resolve().parents[1] / "assets"
NAME = "bay_area_permits"
DESCRIPTION = "Search Bay Area building permit records, inspect source coverage, or retrieve the bundled SF café-opening leads with primary evidence."
SOURCES = ("housing", "sf", "regional")
PARAMETERS = {
    "type": "object", "additionalProperties": False, "required": ["operation"],
    "properties": {
        "operation": {"type": "string", "enum": ["search", "coverage", "cafe_leads"]},
        "query": {"type": "string", "description": "Literal address, neighborhood, jurisdiction, permit number, or text."},
        "county": {"type": "string", "enum": list(COUNTIES)},
        "source": {"type": "string", "enum": list(SOURCES)},
        "from_date": {"type": "string", "description": "Inclusive issue date, YYYY-MM-DD."},
        "to_date": {"type": "string", "description": "Inclusive date, YYYY-MM-DD."},
        "limit": {"type": "integer", "minimum": 1, "maximum": 50},
        "offset": {"type": "integer", "minimum": 0},
    }
}


def asset(filename):
    return json.loads((ASSETS / filename).read_text(encoding="utf-8"))


def validate(args):
    if not isinstance(args, dict) or args.keys() - PARAMETERS["properties"].keys():
        raise ValueError("Expected an object with only documented fields")
    if "operation" not in args:
        raise ValueError("operation is required")
    for key, value in args.items():
        rule = PARAMETERS["properties"][key]
        if rule["type"] == "string" and not isinstance(value, str):
            raise ValueError(f"{key} must be a string")
        if "enum" in rule and value not in rule["enum"]:
            raise ValueError(f"Unsupported {key}")
        if rule["type"] == "integer" and (type(value) is not int or value < rule["minimum"] or value > rule.get("maximum", value)):
            raise ValueError(f"Invalid {key}")
    for key in ("from_date", "to_date"):
        if key in args and datetime.date.fromisoformat(args[key]).isoformat() != args[key]:
            raise ValueError("Expected YYYY-MM-DD")
    if args.get("from_date", "") > args.get("to_date", "9999-12-31"):
        raise ValueError("Invalid date range")
    if args["operation"] == "coverage" and args.keys() - {"operation","county","source","offset","limit"}:
        raise ValueError("Coverage accepts county, source and paging filters")


def bundled():
    data = asset("regional.json")
    runs = [dict(zip(("source","county","start","end","status","rows_received","checked"), row)) for row in data["coverage"]]
    return data["records"], runs


def snapshot_records(rows):
    for source, county, jurisdiction, number, address, date, kind, rid in rows:
        if source == "sf":
            url = SF + "?" + urlencode({"record_id":rid})
        else:
            url = HCD + "/datastore_search?" + urlencode({"resource_id": RESOURCE, "filters":json.dumps({"_id":int(rid)})})
        yield dict(source=source,county=county,jurisdiction=jurisdiction,number=number,address=address,date=date,type=kind,id=rid,url=url)


def dispatch(args):
    validate(args)
    operation = args["operation"]
    dbpath = os.environ.get("BAY_PERMITS_DB")
    if operation == "cafe_leads":
        rows = [dict(r, source="sf") for r in asset("cafes.json")]
        coverage = [dict(source="sf", county="San Francisco", start="2026-09-10", end="2026-12-08", status="success", unit="classified café lead addresses")]
        dataset = "bundled_cafe_snapshot"
    elif dbpath:
        with sqlite3.connect(Path(dbpath).resolve().as_uri()+"?mode=ro",uri=True) as db:
            db.row_factory = sqlite3.Row
            coverage = [dict(r) for r in db.execute("SELECT * FROM runs ORDER BY county,source,start")]
            if operation=="search":
                # Bound result size even when an operator mounts a multi-million-row index.
                clauses, params = [], []
                for field, column, op in (("county","county","="),("source","source","="),("from_date","date",">="),("to_date","date","<=")):
                    if field in args:
                        clauses.append(column+op+"?");params.append(args[field])
                if args.get("query"):
                    fields=("address","number","jurisdiction","description","type","county")
                    clauses.append("instr(lower("+"||' '||".join("coalesce("+f+",'')" for f in fields)+"),lower(?))>0")
                    params.append(args["query"])
                where = " WHERE "+" AND ".join(clauses) if clauses else ""
                total=db.execute("SELECT count(*) FROM records"+where,params).fetchone()[0]
                limit,offset=args.get("limit",10),args.get("offset",0)
                records=[dict(r) for r in db.execute("SELECT * FROM records"+where+" ORDER BY date DESC,source,county,id LIMIT ? OFFSET ?",[*params,limit,offset])]
                return envelope("operator_database",args,records,total,coverage)
        rows = coverage
        dataset = "operator_database"
    else:
        raw,coverage = bundled()
        rows = snapshot_records(raw) if operation=="search" else coverage
        dataset = "bundled_public_snapshot"
    term=args.get("query","").casefold()
    hits=[]
    for r in rows:
        if any(k in args and r[k]!=args[k] for k in ("county","source")):
            continue
        if operation!="coverage" and not args.get("from_date","")<=r["date"]<=args.get("to_date","9999-12-31"):
            continue
        if term and term not in " ".join(str(v) for k,v in r.items() if k!="url" and v is not None).casefold():
            continue
        hits.append(r)
    offset,limit=args.get("offset",0),args.get("limit",10)
    return envelope(dataset,args,hits[offset:offset+limit],len(hits),coverage)


def envelope(dataset,args,records,total,coverage):
    end=args.get("offset",0)+len(records)
    spans=[r for r in coverage if all(k not in args or r[k]==args[k] for k in ("county","source"))]
    return {"dataset":dataset,"operation":args["operation"],"total":total,"records":records,
            "next_offset":end if end<total else None,
            "coverage":spans if args["operation"]!="coverage" else []}


if __name__ == "__main__":
    try:
        if sys.argv[1:]==["--schema","openai"]:
            output={"type":"function","name":NAME,"description":DESCRIPTION,"parameters":PARAMETERS,"strict":False}
        elif sys.argv[1:]==["--schema","claude"]:
            output={"name":NAME,"description":DESCRIPTION,"input_schema":PARAMETERS}
        elif not sys.argv[1:]:
            output=dispatch(json.load(sys.stdin))
        else:
            raise ValueError("Use stdin JSON or --schema openai|claude")
        print(json.dumps(output,allow_nan=False))
    except (ValueError,KeyError,OSError,sqlite3.Error) as exc:
        print(json.dumps({"error":str(exc)}))
        sys.exit(2)
