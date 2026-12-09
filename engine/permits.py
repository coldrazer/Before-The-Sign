"""Bay Area building-permit index. Python 3.10+, standard library only."""
import argparse
import datetime as dt
import json
import os
import sqlite3
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

COUNTIES = ("Alameda", "Contra Costa", "Marin", "Napa", "San Francisco",
            "San Mateo", "Santa Clara", "Solano", "Sonoma")
RESOURCE = "fe505d9b-8c36-42ba-ba30-08bc4f34e022"
HCD = "https://publish.data.ca.gov/api/3/action"
SF = "https://data.sf.gov/resource/i98e-djp9.json"
SHOVELS = "https://api.shovels.ai/v2"


def get(url, params, headers=None):
    req = urllib.request.Request(url + "?" + urllib.parse.urlencode(params),
                                 headers={"User-Agent": "BeforeTheSign/1.0", **(headers or {})})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=60) as response:
                return json.load(response)
        except urllib.error.HTTPError as exc:
            if exc.code not in (429, 500, 502, 503, 504) or attempt == 3:
                raise
            retry = exc.headers.get("Retry-After", "")
            time.sleep(min(int(retry), 60) if retry.isdigit() else 2 ** attempt)
        except (TimeoutError, urllib.error.URLError):
            if attempt == 3:
                raise
            time.sleep(2 ** attempt)


def housing(county, start, end):
    # CKAN row IDs identify reported activity rows, not individual permits.
    last = 0
    fields = ("_id", "JURIS_NAME", "JURS_TRACKING_ID", "STREET_ADDRESS", "BP_ISSUE_DT1",
              "PROJECT_NAME", "UNIT_CAT", "NO_BUILDING_PERMITS", "NOTES")
    columns = ",".join('"'+f+'"' for f in fields)
    while True:
        query = (f'SELECT {columns} FROM "{RESOURCE}" WHERE "CNTY_NAME"=\'{county}\' '
                 f'AND "BP_ISSUE_DT1" BETWEEN \'{start}\' AND \'{end}\' '
                 f'AND "NO_BUILDING_PERMITS">0 AND "_id">{last} ORDER BY "_id" LIMIT 1000')
        result = get(HCD+"/datastore_search_sql", {"sql": query})
        if not result.get("success"):
            raise ValueError("HCD rejected the query")
        rows = result["result"]["records"]
        if not rows:
            return
        for row in rows:
            rid = int(row["_id"])
            if rid <= last:
                raise ValueError("HCD pagination stopped advancing")
            last = rid
            link = HCD+"/datastore_search?"+urllib.parse.urlencode(
                {"resource_id": RESOURCE, "filters": json.dumps({"_id": rid})})
            yield (str(rid),row["JURIS_NAME"],row["JURS_TRACKING_ID"],row["STREET_ADDRESS"],
                   row["BP_ISSUE_DT1"],row["UNIT_CAT"],row["NOTES"] or row["PROJECT_NAME"],
                   row["NO_BUILDING_PERMITS"],link)


def san_francisco(county, start, end):
    stop = dt.date.fromisoformat(end) + dt.timedelta(days=1)
    offset = 0
    while True:
        rows = get(SF, {"$where": f"issued_date >= '{start}' AND issued_date < '{stop}'",
                        "$order": "issued_date, record_id","$limit":1000,"$offset":offset})
        for r in rows:
            rid = r["record_id"]
            addr = " ".join(str(r[k]) for k in ("street_number","street_number_suffix","street_name","street_suffix") if r.get(k))
            yield (rid, county, r["permit_number"], addr, r["issued_date"][:10],
                   r.get("permit_type_definition"), r.get("description"), 1, SF+"?record_id="+urllib.parse.quote(rid))
        if len(rows)<1000:
            return
        offset += len(rows)


def regional(county, start, end):
    key = os.environ.get("SHOVELS_API_KEY")
    if not key:
        raise ValueError("Set SHOVELS_API_KEY to use the commercial building-permit feed")
    headers = {"X-API-Key":key}
    items = get(SHOVELS+"/counties/search", {"q":county},headers)["items"]
    matches = [x for x in items if x["state"]=="CA" and
               x["name"].split(",")[0].casefold().removesuffix(" county")==county.casefold()]
    if len(matches)!=1:
        raise ValueError(f"Expected one California county match, found {len(matches)}")
    args = {"geo_id":matches[0]["geo_id"],"permit_from":start,"permit_to":end,"size":100}
    seen = set()
    while True:
        page = get(SHOVELS+"/permits/search",args,headers)
        for r in page["items"]:
            addr = r.get("address") or {}
            yield (r["id"],r.get("jurisdiction"),r.get("number"),
                   " ".join(str(addr[k]) for k in ("street_no","street","city") if addr.get(k)),
                   r.get("issue_date") or r.get("file_date") or r.get("start_date"),
                   r.get("type"),r.get("description"),1,SHOVELS+"/permits?"+urllib.parse.urlencode({"id":r["id"]}))
        cursor = page.get("next_cursor")
        if not cursor:
            return
        if cursor in seen:
            raise ValueError("Repeated provider cursor")
        seen.add(cursor)
        args["cursor"] = cursor


FEEDS = {"housing": housing, "sf": san_francisco, "regional": regional}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--db", default="bay-permits.sqlite")
    sub = parser.add_subparsers(dest="command", required=True)
    sync = sub.add_parser("sync")
    sync.add_argument("--source", choices=FEEDS, default="housing")
    sync.add_argument("--from", dest="start",type=dt.date.fromisoformat,required=True)
    sync.add_argument("--to", dest="end",type=dt.date.fromisoformat,required=True)
    sync.add_argument("--county",choices=COUNTIES)
    find = sub.add_parser("search")
    find.add_argument("text",nargs="?",default="")
    find.add_argument("--county",choices=COUNTIES)
    find.add_argument("--source",choices=FEEDS)
    sub.add_parser("coverage")
    args = parser.parse_args()
    db = sqlite3.connect(args.db,timeout=60)
    db.row_factory = sqlite3.Row
    db.executescript("""CREATE TABLE IF NOT EXISTS records(source,county,id,jurisdiction,number,address,date,type,description,reported_count,url,PRIMARY KEY(source,county,id));
    CREATE INDEX IF NOT EXISTS county_date ON records(county,date);
    CREATE TABLE IF NOT EXISTS runs(source,county,start,end,status,rows_received,checked,detail,PRIMARY KEY(source,county,start,end));""")
    if args.command=="sync":
        if args.start>args.end: parser.error("--from must precede --to")
        counties = [args.county] if args.county else COUNTIES
        if args.source=="sf":
            if args.county not in (None,"San Francisco"): parser.error("The SF feed covers San Francisco only")
            counties=["San Francisco"]
        failed=False
        for county in counties:
            count=0
            try:
                with db:
                    for row in FEEDS[args.source](county,args.start.isoformat(),args.end.isoformat()):
                        db.execute("INSERT OR REPLACE INTO records VALUES (?,?,?,?,?,?,?,?,?,?,?)",(args.source,county,*row))
                        count+=1
                status, detail="success",""
            except (OSError,ValueError,KeyError,sqlite3.Error) as exc:
                failed=True
                status, detail="failed",str(exc)
            with db:
                db.execute("INSERT OR REPLACE INTO runs VALUES(?,?,?,?,?,?,?,?)",(args.source,county,args.start.isoformat(),args.end.isoformat(),status,count,dt.datetime.now(dt.timezone.utc).isoformat(),detail))
            print(county,status,count,detail,flush=True)
        return int(failed)
    if args.command=="coverage":
        cursor=db.execute("SELECT * FROM runs ORDER BY county,source,start")
    else:
        cursor=db.execute("""SELECT * FROM records WHERE (? IS NULL OR county=?) AND (? IS NULL OR source=?)
        AND instr(lower(coalesce(address,'')||' '||coalesce(description,'')||' '||coalesce(jurisdiction,'')||' '||coalesce(type,'')||' '||coalesce(number,'')),lower(?))>0 ORDER BY date DESC,id""",
                          (args.county,args.county,args.source,args.source,args.text))
    for row in cursor: print(json.dumps(dict(row),ensure_ascii=True))


if __name__=="__main__":
    sys.exit(main())
