import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';

const root = path.resolve(import.meta.dirname, '..');
const permitsSource = fs.readFileSync(path.join(root, 'src/permits.js'), 'utf8');
const snapshotRows = JSON.parse(fs.readFileSync(path.join(root, 'src/permits.json'), 'utf8'));

function loadPermits(overrides = {}) {
  const ctx = {
    Intl,
    Date,
    Map,
    Set,
    Array,
    String,
    Number,
    Boolean,
    Object,
    Error,
    RegExp,
    URLSearchParams,
    encodeURIComponent,
    AbortSignal,
    fetch: async () => {
      throw new Error('unexpected fetch');
    },
    ...overrides,
  };
  vm.createContext(ctx);
  vm.runInContext(permitsSource, ctx);
  return ctx;
}

function loadFoldIcsLine() {
  const appSource = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
  const match = appSource.match(/function foldIcsLine\(line\)\s*\{[\s\S]*?\n\}/);
  assert.ok(match, 'foldIcsLine helper should exist in src/app.js');
  const ctx = { TextEncoder };
  vm.createContext(ctx);
  vm.runInContext(match[0], ctx);
  return ctx.foldIcsLine;
}

test('bundled demo snapshot matches documented counts and key entries', () => {
  const { groupRecords } = loadPermits();
  assert.equal(snapshotRows.length, 54);
  const groups = groupRecords(snapshotRows);
  const leads = groups.filter(g => g.lead);
  const excluded = groups.filter(g => !g.lead);
  assert.equal(leads.length, 8);
  assert.equal(excluded.length, 43);
  assert.ok(leads.some(g => g.name === '4138 3rd St'));
  assert.ok(excluded.some(g => g.name === '1192 Geneva Ave' && g.finding.label === 'Change away from food service'));
  assert.ok(excluded.some(g => g.name === '272 Claremont Blvd'));
  assert.ok(excluded.some(g => g.name === '1557 Sloat Blvd'));
  assert.ok(excluded.some(g => g.name === '4072 18th St' && g.finding.label === 'Not currently issued'));
  assert.ok(excluded.some(g => g.name === '601 Laguna St' && g.finding.label === 'Existing use or maintenance'));
  assert.ok(excluded.some(g => g.name === '1701 Yosemite Ave' && g.finding.label === 'Existing use or maintenance'));
  const mission595 = excluded.find(g => g.name === '595 Mission St');
  assert.ok(mission595.finding.quote.includes("formerly pete's coffee"));
});

test('classify rejects false positives and captures genuine openings', () => {
  const { classify } = loadPermits();
  const cases = [
    [{ status: 'issued', description: 'renew cafe awning permit.' }, false, 'Opening unconfirmed'],
    [{ status: 'issued', description: 'renew permit for existing coffee counter in vacant stall.' }, false, 'Opening unconfirmed'],
    [{ status: 'issued', description: 'interior office ti, no new cafe included.' }, false, 'Opening unconfirmed'],
    [{ status: 'issued', description: 'remove proposed cafe awning from storefront.' }, false, 'Opening unconfirmed'],
    [{ status: 'issued', description: 'minor interior non-structural alteration to cafe per plan only.' }, false, 'Opening unconfirmed'],
    [{ status: 'issued', description: 'plumbing repairs to a coffee shop restroom.' }, false, 'Opening unconfirmed'],
    [{ status: 'issued', description: 'replace damaged exterior door to cafe.' }, false, 'Existing use or maintenance'],
    [{ status: 'issued', existing_use: 'office', proposed_use: 'office', description: '18th floor ti: new cafe for building employees only.' }, false, 'Existing use or maintenance'],
    [{ status: 'filed', description: 'new cafe in vacant storefront.' }, false, 'Not currently issued'],
    [{ status: 'issued', description: 'convert existing coffee shop into office space.' }, false, 'Change away from food service'],
    [{ status: 'issued', description: 'change of use from existing restaurant to retail clothing store.' }, false, 'Change away from food service'],
    [{ status: 'issued', description: 'change of use from restaurant to a new medical office.' }, false, 'Change away from food service'],
    [{ status: 'issued', existing_use: 'food/beverage hndlng', proposed_use: 'retail sales', description: 'interior work at former cafe space.' }, false, 'Change away from food service'],
    [{ status: 'issued', proposed_use: 'food/beverage hndlng', description: 'ground floor new public cafe and 2nd floor staff coffee station.' }, true, 'New café'],
    [{ status: 'issued', description: 'ti of retail space for coffee and bakery service.' }, true, 'Coffee counter'],
    [{ status: 'issued', description: 'coffee shop\nin existing warm shell space.' }, true, 'Café conversion'],
    [{ status: 'issued', description: 'Build-out of new specialty café in ground floor retail.' }, true, 'New café'],
    [{ status: 'issued', description: 'ti for a new matcha cafe in vacant ground floor.' }, true, 'New café'],
    [{ status: 'issued', description: 'convert existing bakery to cafe.' }, true, 'Café conversion'],
    [{ status: 'issued', description: 'tenant improvement for cafe reopening in vacant unit.' }, true, 'Café conversion'],
    [{ status: 'issued', description: 'change of use from retail to new espresso bar.' }, false, 'Opening unconfirmed'],
    [{ status: 'issued', description: 'replace exterior roofing membrane.' }, false, 'Other permit'],
  ];
  for (const [row, expectedLead, expectedLabel] of cases) {
    const result = classify(row);
    assert.equal(result.lead, expectedLead, row.description);
    assert.equal(result.label, expectedLabel, row.description);
  }

  const coffeehouse = classify({
    status: 'issued',
    description: 'phase one prep. convert vacant store to coffeehouse. paint trim.',
  });
  assert.equal(coffeehouse.lead, true);
  assert.equal(coffeehouse.quote, 'convert vacant store to coffeehouse.');
});

test('address formatting, date/row validation, coordinate bounds, and conflict cross-links', () => {
  const { address, isIsoDate, isValidRow, isSfCoords, groupRecords } = loadPermits();
  assert.equal(address({ street_number: ' 123 ', street_number_suffix: 'A', street_name: '03rd', street_suffix: 'Bl' }), '123A 3rd Blvd');
  assert.equal(address({ street_number: '123', street_number_suffix: '1/2', street_name: 'Main', street_suffix: 'Av', unit: '200', unit_suffix: 'B' }), '123 1/2 Main Ave, Unit 200B');
  assert.equal(address({ street_number: '555', street_name: 'Market', street_suffix: 'St', unit: 'Suite 100' }), '555 Market St, Suite 100');

  assert.equal(isIsoDate('2026-12-08'), true);
  assert.equal(isIsoDate('2026-12-08T10:00:00.000'), true);
  assert.equal(isIsoDate('2026-99-99'), false);
  assert.equal(isIsoDate('2026-02-30'), false);
  assert.equal(isIsoDate(12345), false);

  assert.equal(isValidRow({ record_id: '1', permit_number: 'P1', issued_date: '2026-12-01', description: 'ok' }), true);
  assert.equal(isValidRow({ record_id: '1', permit_number: 'P1', issued_date: '2026-02-30', description: 'bad date' }), false);
  assert.equal(isValidRow({ record_id: '1', permit_number: 'P1', issued_date: '2026-12-01', description: null }), false);

  assert.equal(isSfCoords([-122.41, 37.76]), true);
  assert.equal(isSfCoords([0, 0]), false);
  assert.equal(isSfCoords([-73.98, 40.75]), false);

  const grouped = groupRecords([
    {
      record_id: '1',
      permit_number: 'P1',
      street_number: '100',
      street_name: ' Valencia ',
      street_suffix: 'St',
      unit: '101',
      issued_date: '2026-11-10T10:00:00.000',
      status: 'issued',
      description: 'new cafe in vacant storefront.',
      location: { coordinates: [0, 0] },
    },
    {
      record_id: '2',
      permit_number: 'P2',
      street_number: '100',
      street_name: 'Valencia',
      street_suffix: 'St',
      unit: '101',
      issued_date: '2026-11-20T10:00:00.000',
      status: 'suspend',
      description: 'revision to new cafe.',
      location: { coordinates: [-122.421, 37.771] },
    },
    {
      record_id: '3',
      permit_number: 'P3',
      street_number: '100',
      street_name: 'Valencia',
      street_suffix: 'St',
      unit: '202',
      issued_date: '2026-11-12T10:00:00.000',
      status: 'issued',
      description: 'new cafe in vacant storefront.',
      location: { coordinates: [-122.421, 37.771] },
    },
  ]);
  const unit101Lead = grouped.find(g => g.id === 'lead:100 valencia st, unit 101');
  const unit202Lead = grouped.find(g => g.id === 'lead:100 valencia st, unit 202');
  assert.ok(unit101Lead);
  assert.ok(unit202Lead);
  assert.equal(unit101Lead.coords, undefined);
  assert.equal(unit101Lead.hasConflict, true);
  assert.equal(unit101Lead.relatedExcluded.length, 1);
  assert.equal(unit101Lead.relatedExcluded[0].row.permit_number, 'P2');
  assert.equal(unit202Lead.hasConflict, false);
});

test('fetchRecent classifies HTTP, schema, timeout, and invalid-date errors', async () => {
  await assert.rejects(() => loadPermits().fetchRecent('2026-99-99'), { code: 'invalid-date' });
  await assert.rejects(
    () => loadPermits({ fetch: async () => ({ ok: false, status: 429 }) }).fetchRecent('2026-12-08'),
    { code: 'http', status: 429 }
  );
  await assert.rejects(
    () =>
      loadPermits({
        fetch: async () => ({ ok: true, json: async () => [{ record_id: '1', permit_number: 'P1', issued_date: 'not-a-date', description: 'cafe' }] }),
      }).fetchRecent('2026-12-08'),
    { code: 'schema' }
  );
  await assert.rejects(
    () =>
      loadPermits({
        fetch: async () => {
          const err = new Error('timed out');
          err.name = 'TimeoutError';
          throw err;
        },
      }).fetchRecent('2026-12-08'),
    { code: 'timeout' }
  );
});

test('foldIcsLine enforces RFC 5545 75-octet limit without splitting UTF-8 code points', () => {
  const foldIcsLine = loadFoldIcsLine();
  const encoder = new TextEncoder();
  const sample = 'DESCRIPTION:Open Before the Sign Goes Up and check your weekly café café café permit alert digest.';
  const folded = foldIcsLine(sample);
  for (const part of folded.split('\r\n')) {
    assert.ok(encoder.encode(part).length <= 75, 'Line exceeded 75 octets: ' + part);
  }
  assert.equal(folded.replaceAll('\r\n ', ''), sample);
});

test('built HTML matches src/build.mjs byte-for-byte with expected hardening', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bts-parity-'));
  try {
    execFileSync(process.execPath, [path.join(root, 'src/build.mjs'), tmp], { stdio: 'pipe' });
    const committed = fs.readFileSync(path.join(root, 'Before the Sign Goes Up.html'));
    const rebuilt = fs.readFileSync(path.join(tmp, 'Before the Sign Goes Up.html'));
    assert.equal(Buffer.compare(committed, rebuilt), 0, 'Committed HTML is out of sync with src/');
    const text = committed.toString('utf8');
    assert.match(text, /http-equiv="Content-Security-Policy"/);
    assert.match(text, /<script>\(function \(\) \{\n'use strict';/);
    assert.equal((text.match(/<style>/g) || []).length, 1);
    assert.equal((text.match(/<\/style>/g) || []).length, 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Windows scripts use CRLF line endings', () => {
  for (const rel of ['Weekly alerts.cmd', 'support/weekly-task.ps1']) {
    const raw = fs.readFileSync(path.join(root, rel), 'binary');
    assert.ok(raw.includes('\r\n'), rel + ' should contain CRLF endings');
    assert.equal(/(?<!\r)\n/.test(raw), false, rel + ' should not contain bare LF endings');
  }
});
