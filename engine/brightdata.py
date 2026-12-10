"""Bright Data enrichment for permit records.

Permits say what is being built. They rarely say who is moving in.
This module asks the live web, through the Bright Data request API,
what is already public about a permit address: a signed lease
story, a help wanted post, a coming soon listing, a local news
item. Results come back as plain source links so a person can
judge each one.

Standard library only, matching the rest of the engine. Calls go
to POST https://api.brightdata.com/request with a named zone, per
the Bright Data API documentation: a SERP zone for search results
and a Web Unlocker zone for page fetches. The API token is read
from the BRIGHTDATA_API_TOKEN environment variable and is never
stored in the repo or the database. Zone names come from
BRIGHTDATA_SERP_ZONE and BRIGHTDATA_UNLOCKER_ZONE, falling back
to BRIGHTDATA_ZONE. With no token the module reports itself
unconfigured and every caller degrades to the plain permit record.
"""
import argparse
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

API = "https://api.brightdata.com/request"
TIMEOUT = 90


class BrightDataError(RuntimeError):
    pass


def token():
    return os.environ.get("BRIGHTDATA_API_TOKEN", "").strip()


def configured():
    return bool(token())


def _zone(kind):
    specific = os.environ.get(f"BRIGHTDATA_{kind}_ZONE", "").strip()
    return specific or os.environ.get("BRIGHTDATA_ZONE", "").strip()


def _post(payload, opener=urllib.request.urlopen):
    if not configured():
        raise BrightDataError("BRIGHTDATA_API_TOKEN is not set")
    request = urllib.request.Request(
        API,
        data=json.dumps(payload).encode(),
        headers={
            "Authorization": "Bearer " + token(),
            "Content-Type": "application/json",
            "User-Agent": "BeforeTheSign/1.0",
        },
        method="POST",
    )
    try:
        with opener(request, timeout=TIMEOUT) as response:
            body = response.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as exc:
        raise BrightDataError(f"Bright Data returned HTTP {exc.code}") from exc
    except (TimeoutError, urllib.error.URLError) as exc:
        raise BrightDataError("Bright Data request failed") from exc
    try:
        return json.loads(body)
    except json.JSONDecodeError:
        return body


def _results(raw):
    """Pull a flat list of {title, url, snippet} out of a SERP reply."""
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except json.JSONDecodeError:
            return []
    if isinstance(raw, dict):
        raw = raw.get("organic") or raw.get("results") or []
    found = []
    for item in raw if isinstance(raw, list) else []:
        if not isinstance(item, dict):
            continue
        url = item.get("link") or item.get("url") or ""
        if not url.startswith("http"):
            continue
        found.append({
            "title": item.get("title") or item.get("name") or "",
            "url": url,
            "snippet": item.get("description") or item.get("snippet") or "",
        })
    return found


def search(query, opener=urllib.request.urlopen):
    """One live web search through a Bright Data SERP zone."""
    zone = _zone("SERP")
    if not zone:
        raise BrightDataError("BRIGHTDATA_SERP_ZONE is not set")
    url = "https://www.google.com/search?" + urllib.parse.urlencode(
        {"q": query, "gl": "us", "hl": "en", "brd_json": "1"})
    return _results(_post({"zone": zone, "url": url, "format": "raw"}, opener))


def scrape_markdown(url, opener=urllib.request.urlopen):
    """Fetch one page as markdown through a Bright Data Unlocker zone."""
    zone = _zone("UNLOCKER")
    if not zone:
        raise BrightDataError("BRIGHTDATA_UNLOCKER_ZONE is not set")
    raw = _post({"zone": zone, "url": url, "format": "raw",
                 "data_format": "markdown"}, opener)
    if isinstance(raw, dict):
        return raw.get("markdown") or raw.get("content") or ""
    return raw if isinstance(raw, str) else ""


def enrich(address, city, description="", opener=urllib.request.urlopen):
    """What the live web already says about one permit address."""
    place = f"{address}, {city}".strip(", ")
    queries = [f'"{address}" {city}']
    if description:
        queries.append(f"{place} new business opening")
    seen, found = set(), []
    for query in queries:
        for item in search(query, opener):
            if item["url"] not in seen:
                seen.add(item["url"])
                found.append(item)
    return {"address": place, "sources": found[:10]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("address")
    parser.add_argument("city", nargs="?", default="San Francisco")
    parser.add_argument("description", nargs="?", default="")
    args = parser.parse_args()
    if not configured():
        print("BRIGHTDATA_API_TOKEN is not set. Enrichment is off; "
              "permit records still work without it.")
        sys.exit(2)
    try:
        print(json.dumps(enrich(args.address, args.city, args.description), indent=2))
    except BrightDataError as exc:
        print(str(exc))
        sys.exit(1)
