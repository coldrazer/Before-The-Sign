# Agent harness integration

Requires Python 3.10+ and its standard library. Resolve the installed skill directory inside the sandbox. Pass user input as JSON through stdin. The default search performs no network requests and requires no credentials.

## Register and invoke a tool

From the skill folder, run one of the following to emit a tool definition for the OpenAI Responses API or Anthropic Messages API.

```sh
python scripts/agent_tool.py --schema openai
python scripts/agent_tool.py --schema claude
```

Pass the resulting object in your request’s tools array. Route calls named `bay_area_permits` to the runner. For example, this host adapter returns a JSON string directly usable as tool output.

```python
import json
import subprocess
import sys
from pathlib import Path

def run_permit_tool(skill_dir, arguments):
    runner = Path(skill_dir).resolve() / "scripts" / "agent_tool.py"
    process = subprocess.run(
        [sys.executable, str(runner)], input=json.dumps(arguments),
        text=True, capture_output=True, timeout=60, check=False,
    )
    if process.returncode and not process.stdout.strip():
        raise RuntimeError("Permit runner failed")
    return json.dumps(json.loads(process.stdout))
```

For OpenAI, decode the function call’s JSON arguments, then return a `function_call_output` with its `call_id` and the string from the adapter. For Claude, pass the `tool_use.input` object to the adapter and send a `tool_result` block with the matching `tool_use_id` in the next user message; set `is_error` when the returned object contains `error`. Continue the model call with the result.

The result envelope includes dataset, operation, total, records, next_offset and coverage. Invalid requests exit with status 2 and a JSON error. A query returning zero matches exits successfully. Always check coverage before interpreting a zero.

## Use current data

The bundled engine can synchronize into a writable operator-owned SQLite database. Example:

```sh
python scripts/permits.py --db /workspace/data/permits.sqlite sync --source sf --from 2026-12-01 --to 2026-12-08
```

Create the parent directory first. Point the runner process’s `BAY_PERMITS_DB` environment variable at that absolute file. Search and coverage then open it read-only. Café leads continue to use the dated, classified SF snapshot. To return to the public snapshot, unset the variable. The packaged regional snapshot searches the published address, number, jurisdiction and type fields; synced databases additionally contain available permit descriptions.

Use `housing` for California annual housing reports, `sf` for live San Francisco building-permit records, and `regional` for the optional Shovels feed. The regional sync uses the operator’s `SHOVELS_API_KEY` environment variable and may incur provider usage. All syncs take explicit inclusive date bounds. Use `--county` to narrow supported feeds. Inspect the exit status and coverage after syncing; a failed county rolls back its batch. The engine retains older indexed records and upserts refreshed source IDs.

## Load the skill

- ChatGPT workspaces with skill uploads enabled: Plugins → Skills → Add → Upload from your computer. Use the packaged skill or its extracted folder as accepted by the upload picker.
- Claude: Plugins → Add → Upload plugin, or Customize → Skills → Upload a skill in the older interface. Upload the ZIP with the named folder at its root.
- Claude Code: extract the folder under `.claude/skills/` in your project. For Codex use `.agents/skills/`.
- OpenAI Agents API: mount the skill folder inside the sandbox and register its parent directory in `environment.capability_directories`. The subprocess tool adapter is also usable in a custom harness that does its own discovery.

[ChatGPT skills](https://help.openai.com/en/articles/20001066-skills-in-chatgpt) · [Claude skills](https://support.claude.com/en/articles/12512180-use-skills-in-claude) · [OpenAI API skills](https://developers.openai.com/api/docs/guides/tools-skills)
