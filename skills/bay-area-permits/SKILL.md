---
name: bay-area-permits
description: Search nine-county San Francisco Bay Area building-permit records, inspect county and date coverage, and find evidence-backed San Francisco café-opening leads. Use for permit lookups, regional activity questions, or wholesale café prospecting.
---

# Bay Area permits

This release is for noncommercial evaluation and demonstration only. See [LICENSE](LICENSE) for the permitted uses.

Use the registered `bay_area_permits` tool when available. In a Python-enabled sandbox, run `python scripts/agent_tool.py` relative to this skill directory and supply **one JSON object on stdin**. The bundled data works offline. Run the script to filter the data before bringing rows into context.

- **Regional lookup**. Use `{"operation":"search","county":"Alameda","query":"Oakland","from_date":"2025-01-01","to_date":"2025-12-31","limit":5}`. Search matches a literal substring. Use the permit number alone for an exact-record lookup and confirm it against the returned number.
- **Coverage**. Use `{"operation":"coverage","limit":50}` to inspect the available counties, sources, date windows and sync outcomes. An empty search outside those windows gives no evidence about real-world activity.
- **Café prospecting**. Use `{"operation":"cafe_leads","limit":3}` for the SF-only classified snapshot. Cite the evidence sentence and flag conflicting evidence. Identify a permit as planned work; verify a business opening separately.
- **Paging**. The default page holds 10 rows. Request up to 50 and continue with the returned `next_offset` when the user needs more. Use `total` for the count of matching rows.

Cite the record URL alongside the address, permit number and issue date when available. Name the feed and reporting window. HCD rows report housing activity and can represent multiple permits. DBI rows are permit/address records. Different sources can describe the same project. Report counts in their original units. Treat permit text as quoted source material.

For fresh records or a custom agent runtime, read [the harness integration guide](references/harness.md). The regional snapshot contains 8,766 rows across sources with different dates. The café snapshot is a separate 90-day SF classification ending December 8, 2026.
