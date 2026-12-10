"""Local HTTP service for the rolling San Francisco permit index."""
import argparse
import datetime as dt
import json
import re
import sqlite3
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from zoneinfo import ZoneInfo

import brightdata
from business_types import TYPES, classify
from permits import san_francisco

ROOT = Path(__file__).resolve().parents[1]
CITY = "San Francisco"
REFRESH = threading.Lock()
SCHEMA = """
CREATE TABLE IF NOT EXISTS permits(
    id TEXT PRIMARY KEY, number TEXT, address TEXT, issued TEXT NOT NULL,
    type TEXT, description TEXT, tags TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS issued_idx ON permits(issued DESC,id);
CREATE VIRTUAL TABLE IF NOT EXISTS permit_search USING fts5(terms);
CREATE TABLE IF NOT EXISTS coverage(slot INTEGER PRIMARY KEY, start TEXT, end TEXT);
CREATE TABLE IF NOT EXISTS enrichment(id TEXT PRIMARY KEY, payload TEXT NOT NULL, fetched TEXT NOT NULL);
"""


def refresh(db, today):
    start = (today - dt.timedelta(days=89)).isoformat()
    end = today.isoformat()
    incoming = list(san_francisco(CITY, start, end))
    with db:
        db.execute("DELETE FROM permits")
        db.execute("DELETE FROM permit_search")
        for rid, _, number, address, issued, kind, description, _, _ in incoming:
            tags = classify(description)
            db.execute("INSERT OR REPLACE INTO permits VALUES (?,?,?,?,?,?,?)",
                       (rid, number, address, issued, kind, description, json.dumps(tags)))
        for rowid, rid, number, address, issued, kind, description, tags in db.execute(
                "SELECT rowid,* FROM permits"):
            labels = [word for key in json.loads(tags) for word in [TYPES[key][0], *TYPES[key][1]]]
            terms = [CITY, "DataSF", rid, number, address, issued, kind, description, *labels]
            db.execute("INSERT INTO permit_search(rowid,terms) VALUES (?,?)",
                       (rowid, " ".join(filter(None, terms))))
        db.execute("INSERT OR REPLACE INTO coverage VALUES (1,?,?)", (start, end))


def result(db, query=""):
    coverage = db.execute("SELECT start,end FROM coverage").fetchone()
    if not coverage:
        return None
    tokens = re.findall(r"[^\W_]+", query)
    sql = "SELECT id,number,address,issued,type,tags FROM permits"
    params = ()
    if tokens:
        sql += " WHERE rowid IN (SELECT rowid FROM permit_search WHERE permit_search MATCH ?)"
        params = (" AND ".join('"' + token + '"*' for token in tokens),)
    records, tags = [], {}
    for rid, number, address, issued, kind, labels in db.execute(sql+" ORDER BY issued DESC,id", params):
        records.append(["sf", CITY, CITY, number, address, issued, kind, rid])
        if labels != "[]":
            tags["sf:"+rid] = json.loads(labels)
    return dict(start=coverage[0], end=coverage[1], records=records, businessTags=tags)


class Handler(SimpleHTTPRequestHandler):
    def reply(self, code, data):
        body = json.dumps(data).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def enrich(self, permit_id):
        with sqlite3.connect(self.server.database) as db:
            row = db.execute("SELECT payload FROM enrichment WHERE id=?",
                             (permit_id,)).fetchone()
            if row:
                return 200, json.loads(row[0])
            permit = db.execute(
                "SELECT address,description FROM permits WHERE id=?",
                (permit_id,)).fetchone()
        if not permit:
            return 404, {"error": "No permit with that id in the current index."}
        if not brightdata.configured():
            return 200, {"id": permit_id, "configured": False, "sources": [],
                         "note": "Bright Data enrichment is off. Set "
                                 "BRIGHTDATA_API_TOKEN to enable it."}
        try:
            data = brightdata.enrich(permit[0], CITY, permit[1] or "")
        except brightdata.BrightDataError as exc:
            return 502, {"error": str(exc)}
        data.update(id=permit_id, configured=True)
        with sqlite3.connect(self.server.database) as db:
            db.execute("INSERT OR REPLACE INTO enrichment VALUES (?,?,?)",
                       (permit_id, json.dumps(data),
                        dt.datetime.now(dt.timezone.utc).isoformat()))
        return 200, data

    def do_GET(self):
        url = urlsplit(self.path)
        if url.path == "/api/enrich":
            code, data = self.enrich(parse_qs(url.query).get("id", [""])[0])
            return self.reply(code, data)
        if url.path == "/api/permits":
            with sqlite3.connect(self.server.database) as db:
                db.execute("BEGIN")
                self.reply(200, result(db, parse_qs(url.query).get("q", [""])[0]))
            return
        if url.path in ("/", "/index.html"):
            body = (ROOT/"index.html").read_bytes().replace(b"<body>", b'<body data-city-api="/api/permits">')
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.end_headers()
            self.wfile.write(body)
            return
        target = Path(self.translate_path(self.path)).resolve()
        if not target.is_relative_to(ROOT) or not target.is_file() or (
            target.parent not in (ROOT/"docs", ROOT/"media") and target.name not in
            {"regional-data.js","regional-ui.js","city-pull.js","business-rules.json",
             "site.css","Before the Sign Goes Up.html","LICENSE"}):
            return self.send_error(404)
        super().do_GET()

    def do_POST(self):
        if self.path != "/api/permits/pull":
            return self.send_error(404)
        if self.headers.get("X-Permit-Pull") != "1":
            return self.send_error(403)
        if not REFRESH.acquire(blocking=False):
            return self.reply(409, {"error":"Another pull is running. Try again shortly."})
        try:
            with sqlite3.connect(self.server.database) as db:
                refresh(db, dt.datetime.now(ZoneInfo("America/Los_Angeles")).date())
                data = result(db)
            self.reply(200, data)
        except (OSError, ValueError, KeyError, sqlite3.Error) as exc:
            self.log_error("Pull failed: %s", exc)
            self.reply(502, {"error":"City refresh failed. The previous index is available."})
        finally:
            REFRESH.release()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--db", type=Path, default=Path.home()/".before-the-sign"/"city.sqlite")
    parser.add_argument("--port", type=int, default=18765)
    args = parser.parse_args()
    args.db.parent.mkdir(parents=True, exist_ok=True)
    with sqlite3.connect(args.db) as connection:
        connection.execute("PRAGMA journal_mode=WAL")
        connection.executescript(SCHEMA)
    from functools import partial
    server = ThreadingHTTPServer(("127.0.0.1", args.port), partial(Handler, directory=str(ROOT)))
    server.database = args.db
    print(f"Serving http://127.0.0.1:{args.port} with {args.db}", flush=True)
    server.serve_forever()
