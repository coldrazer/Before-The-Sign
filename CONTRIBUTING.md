# Contributing

Before the Sign Goes Up is intentionally built with zero runtime or build dependencies.

## Workflow

1. Edit source files inside `src/` rather than modifying `Before the Sign Goes Up.html` directly.
2. Rebuild the portable single-file explorer from the repository root with Node.js 20+:
   ```sh
   node src/build.mjs .
   ```
3. Run the verification suite (classifier rules, grouping, validation, ICS line folding, Windows CRLF line endings, and byte-for-byte HTML build parity):
   ```sh
   node --test
   ```
4. Commit both your `src/` updates and the rebuilt `Before the Sign Goes Up.html`.

## Conventions

- Keep all generated markup escaped via `esc()` in `src/app.js` and preserve the inline Content-Security-Policy in `src/index.template.html`.
- Add regression test cases in `test/audit.test.mjs` whenever updating `classify()`, `groupRecords()`, or validation helpers in `src/permits.js`.
- Keep Windows scripts (`Weekly alerts.cmd`, `support/weekly-task.ps1`) with CRLF line endings (enforced by `.gitattributes` and checked by `node --test`).
