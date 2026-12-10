<p align="center">
  <img src="media/bay-storefront.webp" alt="Before the Sign Goes Up — San Francisco Café Permit Explorer banner" width="100%">
</p>

<h1 align="center">Before the Sign Goes Up</h1>

<p align="center">
  A searchable nine-county Bay Area permit index and an offline café-opening map for San Francisco.
</p>

<p align="center">
  <a href="https://github.com/coldrazer/before-the-sign/actions/workflows/ci.yml"><img src="https://github.com/coldrazer/before-the-sign/actions/workflows/ci.yml/badge.svg" alt="CI status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Demo--Only-104a38" alt="Demo-only license"></a>
  <img src="https://img.shields.io/badge/dependencies-zero-104a38" alt="Zero dependencies">
  <img src="https://img.shields.io/badge/node-%E2%89%A5%2020-104a38" alt="Node.js 20 or newer">
  <img src="https://img.shields.io/badge/mode-offline%20first-c4542f" alt="Offline first">
</p>

---

## Use the permit index in an agent

The **Bay Area Permits** skill lets ChatGPT, Claude, and custom agent harnesses search the bundled index, check county and date coverage, and cite the source behind a San Francisco café lead. The offline runner requires Python 3.10 or later.

[Download the installable skill ZIP](https://raw.githubusercontent.com/coldrazer/Before-The-Sign/main/skills/bay-area-permits.zip) · [Browse the skill source](skills/bay-area-permits/) · [Install or wire up a custom harness](skills/bay-area-permits/references/harness.md)

Try asking: “Find the café permit for 4138 3rd Street, quote the evidence, and link to the city record.”

## Bay Area permit engine

Open [the Bay Area permit index](https://coldrazer.github.io/Before-The-Sign/) online, or open **index.html** in a checkout to search the regional snapshot offline. Filter by business type, county, or source, search an address, city, or permit number, and follow the source record. The included public index has **8,766 source rows**: 8,461 California housing activity rows with issue dates in 2025 and 305 San Francisco DBI building-permit records issued December 1–8, 2026. The housing import includes 109 distinct reporting jurisdiction names across the nine counties.

Type “cafes,” “coffee shops,” or “tech stores” in the search box, or use the Business type menu alongside an address or city. Labels describe a use mentioned in the permit and can include renovations. Unclassified contains records without a recognized use. A category can have zero matches in the published period.

![Regional permit index filtered to Alameda County](media/regional-index.jpg)

| Feed | Geography | What a row represents |
| --- | --- | --- |
| California HCD Table A2 | Alameda, Contra Costa, Marin, Napa, San Francisco, San Mateo, Santa Clara, Solano, Sonoma | An annual housing activity row reporting issued permits. A row can represent several permits. |
| San Francisco DBI | City and County of San Francisco | An issued building-permit address record. The engine includes every description in the requested date window. |
| Shovels API v2 | Queries each of the nine California counties | A provider building-permit record. Includes available commercial and residential categories. Requires an account and API key. |

Coverage depends on the publisher, reporting lag, and the requested period. Different feeds may describe the same project. They keep separate identities and counts. Annual housing reports omit commercial-only activity. Check the issuing agency for definitive status. [HCD catalog](https://data.ca.gov/@california-department-of-housing-and-community-development/housing-element-annual-progress-report-apr-data-by-jurisdiction-and-year) · [DataSF](https://data.sf.gov/d/i98e-djp9) · [Shovels coverage](https://www.shovels.ai/coverage)

### Collect and search

Use Python 3.10+ from the repository root. The engine uses the standard library and writes a local SQLite database. The default housing sync visits all nine counties.

```sh
python engine/permits.py sync --from 2025-01-01 --to 2025-12-31
python engine/permits.py sync --source sf --from 2026-12-01 --to 2026-12-08
python engine/permits.py search --county Alameda Oakland
python engine/permits.py coverage
python engine/export.py bay-permits.sqlite regional-data.js
```

Set `SHOVELS_API_KEY` in your local environment to query the broader provider feed. Then run `python engine/permits.py sync --source regional --from 2026-12-01 --to 2026-12-08`. Provider usage may count against your plan. The connector follows pagination without a café keyword or status filter. Date windows use each publisher’s semantics. Public feeds use issue dates; Shovels applies its documented permit interval filters.

Search writes newline-delimited JSON. Add `--source` or `--county` to narrow it, or omit the search text to export every indexed row. Place `--db PATH` **before** the command to select another database. Syncs upsert per source/county ID and retain history. A failed county rolls back its partial writes and appears in `coverage`; the run exits nonzero. The static export contains public-feed fields only. Provider credentials and licensed records stay on the machine.

Run `python -m unittest discover -s engine` for connector tests. Live housing and DBI imports were verified. The commercial connector was tested against the published v2 contract and paginated fixtures; a live check requires your key.


## San Francisco café explorer

Wholesale coffee roasters, pastry suppliers, and equipment vendors win accounts when they reach new operators during build-out—not weeks after grand opening. **Before the Sign Goes Up** turns public [San Francisco Department of Building Inspection](https://data.sf.gov/d/i98e-djp9) permit descriptions into an interactive map and shortlist packaged inside a single portable HTML file (`Before the Sign Goes Up.html`, ~1 MB) with embedded SVG cartography, bundled typography, transparent rule-based classification, and zero backend infrastructure.

- **Works offline out of the box** — Ships with a bundled 90-day snapshot (**September 10 – December 8, 2026**: 54 candidate permit records grouped into 8 café lead addresses and 43 excluded addresses).
- **One-click live DataSF refresh** — Fetches candidate building permits with an `issued_date` in the last 90 days directly from DataSF (`i98e-djp9`) in the browser and applies all classification locally.
- **No build dependencies or tracking** — Built strictly with the Node.js standard library; no analytics, remote fonts, tile servers, or third-party scripts.

---

## Café explorer screenshots

### Café permit explorer
Interactive vector basemap of San Francisco with ranked café leads, period/text filters (including exact permit-number promotion), quoted classification evidence, expandable city details, and direct DataSF record links.

![Café permit explorer showing 4138 3rd St selected with expanded permit evidence](docs/screenshot-explorer.png)

### Excluded permits & directional filtering
Every screened-out permit remains inspectable alongside the reason it was excluded—such as `1192 Geneva Ave`, where a former restaurant is converting *away* from food service into a pet grooming shop—so sales teams can trust the filter and spot edge cases. Co-located addresses fan out automatically with leader ticks so stacked pins stay clickable.

![Excluded permits view showing 1192 Geneva Ave changing from a restaurant to a pet grooming shop](docs/screenshot-excluded.png)

### Saved leads shortlist & weekly alerts

<table>
  <tr>
    <td width="50%">
      <img src="docs/screenshot-saved.png" alt="Saved café leads shortlist view">
      <br>
      <sub><b>Saved leads:</b> Bookmark addresses into a persistent shortlist with full multi-permit history archived when records age out of the 90-day window. Downgraded leads display an excluded status badge and legend entry.</sub>
    </td>
    <td width="50%">
      <img src="docs/screenshot-alert.png" alt="Weekly café alert dialog">
      <br>
      <sub><b>Weekly alert:</b> Checks DataSF every 7 days while open (catching up on return), highlights newly matched addresses above the map, and exports a recurring RFC 5545 <code>.ics</code> calendar reminder.</sub>
    </td>
  </tr>
</table>

---

## Key Features

| Area | Details |
| --- | --- |
| **Portable single-file app** | Map layers, neighborhood labels, `DM Sans` / `DM Serif Text` WOFF2 fonts, OFL license headers, JS/CSS, and the bundled snapshot compile into [Before the Sign Goes Up.html](Before%20the%20Sign%20Goes%20Up.html). |
| **Interactive SVG map** | Pan via pointer drag or arrow keys; zoom via buttons, `+`/`-`, two-finger pinch, or `Ctrl`/`Cmd` + scroll. Preserves pan/zoom on viewport resize, ignores out-of-county outlier coordinates, fans out co-located pins, and avoids pin-over-label collisions. |
| **Explainable classification** | Extracts the sentence behind each decision, separates unit/suite identifiers when reported by DataSF, handles negation and word boundaries, filters inactive/unissued/completed statuses, and flags active leads that share an address with a conflicting excluded permit. |
| **Search & time windows** | Filter by address, neighborhood, permit number (exact matches surface the matching permit first), or description keywords across the last **90**, **30**, or **7** days relative to the active snapshot window (`America/Los_Angeles`). |
| **Shortlist & cross-tab sync** | Bookmarks, cached permit refreshes, in-app alert schedules, and optional Windows scheduled-check baselines validate safely on load and sync across tabs via the browser `storage` event. |
| **Weekly alert automation** | In-app 7-day check with on-demand **Check now**, stable-UID recurring **Calendar reminder** (`.ics` with UTF-8-safe 75-octet line folding), plus an optional Windows Task Scheduler launcher (`Weekly alerts.cmd`). |
| **Accessibility & hardening** | Strict inline `Content-Security-Policy` pinning `connect-src` to `https://data.sf.gov`, strict-mode IIFE script scope, HTML-escaped rendering, WCAG AA text and `≥ 3:1` control-border/focus contrast, live regions, keyboard focus preservation, and aligned mobile DOM/visual order. |

---

## Quick Start

### Explore immediately (macOS, Windows, Linux)
1. Clone or download this repository.
2. Open **`Before the Sign Goes Up.html`** in Chrome or Edge.
3. Browse the bundled December 8, 2026 snapshot offline, or click **Refresh data** to query the latest 90 days from DataSF.
4. After a live refresh, click **Restore bundled snapshot** in the footer (or open `#snapshot`) to return to the bundled dataset without losing saved leads.

### Optional Windows weekly schedule
Run **`Weekly alerts.cmd`** on Windows to manage a limited-privilege Monday 9:00 AM scheduled task for the current user:

- **`1`** — Enable the weekly Monday 9 AM check in your default browser (`.html` files must default to a web browser, not a code editor).
- **`2`** — Run a scheduled check immediately.
- **`3`** — Unregister the scheduled task and delete its generated wrapper in `%LocalAppData%\Before the Sign Goes Up\`.

The Windows schedule keeps its own check baseline (`before-sign:v1:scheduled`) so launching it does **not** alter your separate in-app weekly alert toggle when that toggle is off.

> **Downloaded from a browser?** Windows applies a Mark-of-the-Web tag to downloaded scripts, which causes PowerShell's `RemoteSigned` policy to block unsigned `support\weekly-task.ps1`. Right-click the downloaded archive (or `support\weekly-task.ps1`), choose **Properties**, check **Unblock**, click **OK**, and re-run `Weekly alerts.cmd`.

---

---

## How Classification Works

When refreshing live data, [src/permits.js](src/permits.js) queries DataSF for records whose `issued_date` falls within the past 90 inclusive San Francisco calendar days and whose lowercase description contains `cafe`, `café`, `coffee`, `bakery`, or `restaurant`, then evaluates ordered local rules:

| Outcome | Label | Summary |
| --- | --- | --- |
| **Lead** (`rank 0`) | `New café` | Unnegated new/proposed/`(n)` café, coffee shop, or coffeehouse (including modifiers like specialty, retail, public, bakery, tea, matcha, gelato, espresso). |
| **Lead** (`rank 1`) | `Café conversion` | Explicit conversion, change of use, or tenant improvement of a non-café/vacant/empty space or warm/cold shell into a café, coffee shop, or coffeehouse. |
| **Lead** (`rank 2`) | `Coffee counter` | Coffee & bakery service, new coffee counter in a retail/vacant unit, or food service equipment for coffee in a vacant/empty space. |
| **Excluded** | `Inactive permit` | Cancelled, withdrawn, revoked, expired, suspended, disapproved, denied, or abandoned city status. |
| **Excluded** | `Change away from food service` | Food-service use converting to non-food occupancy (in description text or structured `existing_use` / `proposed_use` fields). |
| **Excluded** | `Completed work` | City status marked complete. |
| **Excluded** | `Not currently issued` | Records carrying an `issued_date` whose current status is neither `issued` nor `reinstated` (e.g., `filed`). |
| **Excluded** | `Existing use or maintenance` | Office/employee-only amenities, in-kind or fire/water/vandalism repairs, and like-for-like equipment/fixture replacements. |
| **Excluded** | `Opening unconfirmed` / `Restaurant only` / `Other permit` | Mentions coffee/bakery/espresso, restaurant work, or general scope without establishing a new public café opening. |

*Note: Permit text can be incomplete or ambiguous. Treat matched permits as outreach signals and confirm the tenant and opening timeline directly.*

---

## Project Structure

```text
before-the-sign/
├── Before the Sign Goes Up.html   # Compiled standalone offline explorer (tracked for zero-build use)
├── User guide.txt                 # Operator guide and feature walkthrough
├── Weekly alerts.cmd              # Interactive Windows launcher for weekly checks (CRLF)
├── support/
│   └── weekly-task.ps1            # Windows Task Scheduler helper (CRLF)
├── src/
│   ├── index.template.html        # Document shell, SVG icon sprite, CSP header, IIFE mount
│   ├── app.css                    # Responsive layout, contrast-checked theme, map/detail styles
│   ├── permits.js                 # DataSF client, validation, address formatting, classifier, grouping
│   ├── map.js                     # SVG pan/zoom/pinch map, pin fan-out, label collision solver
│   ├── app.js                     # State management, storage guards, alerts, .ics generator, UI wiring
│   ├── build.mjs                  # Zero-dependency Node bundler generating the standalone HTML
│   ├── permits.json               # Bundled 54-record DataSF snapshot (as of 2026-12-08)
│   ├── city.geojson               # San Francisco analysis neighborhood polygons
│   ├── parks.json                 # San Francisco Recreation & Parks polygons
│   ├── streets.json               # San Francisco street centerline segments
│   ├── sans.woff2                 # Embedded DM Sans variable typeface
│   ├── serif.woff2                # Embedded DM Serif Text typeface
│   ├── dmsans-license.txt         # SIL OFL 1.1 license for DM Sans
│   └── dmseriftext-license.txt    # SIL OFL 1.1 license for DM Serif Text
├── test/
│   └── audit.test.mjs             # node:test regression suite + HTML build-parity & CRLF checks
├── docs/                          # README banner and application screenshots
├── .github/workflows/ci.yml       # GitHub Actions CI running node --test
├── CONTRIBUTING.md                # Contribution and rebuild workflow
├── .gitattributes                 # Enforces CRLF on Windows scripts and LF on web sources
└── LICENSE                        # Demo-only license
```

---

## Development & Verification

Requires **Node.js 20 or later** (no `npm install` step).

Rebuild the portable HTML from the repository root (omit `.` to emit into `outputs/`):

```sh
node src/build.mjs .
```

Run the test suite (snapshot counts, classifier regressions, address/date/coordinate/conflict grouping, API error categorization, RFC 5545 `.ics` line folding, Windows CRLF checks, and byte-for-byte parity between `src/` and `Before the Sign Goes Up.html`):

```sh
node --test
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for change conventions.

---

## Data Sources & Attribution

| Asset | Source |
| --- | --- |
| Building permits | DataSF — [`i98e-djp9`](https://data.sf.gov/d/i98e-djp9) (San Francisco Department of Building Inspection) |
| Street centerlines | DataSF — [`3psu-pn9h`](https://data.sf.gov/d/3psu-pn9h) |
| Analysis neighborhoods | DataSF — [`j2bu-swwd`](https://data.sf.gov/d/j2bu-swwd) |
| Recreation & park sites | DataSF — [`gtr9-ntp6`](https://data.sf.gov/d/gtr9-ntp6) |
| Typefaces | DM Sans ([license](src/dmsans-license.txt)) and DM Serif Text ([license](src/dmseriftext-license.txt)), SIL Open Font License 1.1 |
| Live web enrichment | [Bright Data](https://brightdata.com) search and scrape endpoints, used only when an API token is configured |

### Bright Data enrichment: who is moving in

A permit says what is being built. It rarely says who is moving in. The engine can ask the live web, through Bright Data, what is already public about a permit address: a signed lease story, a help wanted post, a coming soon listing, a local news item. Each answer comes back as source links a person can judge, and results are cached in the local index so an address is only looked up once.

Run the city server with a token set and the enrichment endpoint answers per permit:

```
BRIGHTDATA_API_TOKEN=... BRIGHTDATA_SERP_ZONE=... python3 engine/city_server.py
curl "http://127.0.0.1:18765/api/enrich?id=<permit id>"
```

Or try it from the command line:

```
BRIGHTDATA_API_TOKEN=... BRIGHTDATA_SERP_ZONE=... python3 engine/brightdata.py "403 Irving St" "San Francisco"
```

Calls go to the Bright Data request API with a named zone: a SERP zone for search, named by BRIGHTDATA_SERP_ZONE, and a Web Unlocker zone for page fetches, named by BRIGHTDATA_UNLOCKER_ZONE. BRIGHTDATA_ZONE serves as a shared fallback for both.

With no token set, nothing breaks. The endpoint reports that enrichment is off and the permit index works exactly as before. The token is read from the environment only; it is never written to the repo or the database. The same Bright Data scrape call also reaches permit portals that publish no open data feed, which is how coverage can grow to cities the open data pulls cannot see.

---

## Security & Browser Storage

- **Network scope:** Inline `<meta http-equiv="Content-Security-Policy">` locks runtime connections strictly to `https://data.sf.gov` and permits no remote scripts, images, frames, or stylesheets.
- **Local storage scope:** Saved leads (`before-sign:v1:saved`), cached live data (`before-sign:v1:data`), in-app alerts (`before-sign:v1:alert`), and Windows scheduled-check baselines (`before-sign:v1:scheduled`) live strictly in the browser's `localStorage` and are validated defensively on load. Note that Chrome and Edge share one `localStorage` area across local `file://` documents, while other browsers may scope storage per file path.

---

## License

This version is available for **noncommercial evaluation and demonstration only**. Commercial lead generation, paid services, and production use require separate written permission. The [full license](LICENSE) covers project-owned material. Bundled fonts retain their SIL Open Font License, and source records retain their original terms. Earlier Apache 2.0 grants remain in effect.

## Pull the last 90 days of San Francisco permits

Select **Pull last 90 days of SF permits** to retrieve citywide building permits issued from 89 days ago through today in Pacific time. DataSF controls publication timing. Use **Back to Bay Area index** to return to the regional snapshot.

GitHub Pages retrieves the city feed directly in the browser. For persistent storage, run the local SQLite service from the project root with Python 3.10+ and SQLite FTS5. On Windows install the Pacific time zone database first.

    python -m pip install tzdata
    python engine/city_server.py

Open http://127.0.0.1:18765 and click the pull button. The service saves the complete window to ~/.before-the-sign/city.sqlite and restores it on reload. Pass --db PATH or --port PORT to override the defaults. A failed refresh preserves the previous index. SQLite indexes the city record ID, issue date and searchable text.

- GET /api/permits returns the saved window, or JSON null before the first pull.
- GET /api/permits?q=coffee%20shop searches the full-text index by word prefix across permit numbers, addresses, descriptions and business types.
- POST /api/permits/pull with the X-Permit-Pull header set to 1 refreshes the database.
