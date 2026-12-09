'use strict';

const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = name => '<svg class="icon" aria-hidden="true"><use href="#' + name + '"/></svg>';
const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const isPlainObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const bundle = JSON.parse($('snapshot').textContent);
const PREFIX = 'before-sign:v1:';
let toastTimer;
let toastRaf;

function readRaw(key) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw == null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
}
function write(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
function remove(key) {
  try {
    localStorage.removeItem(PREFIX + key);
    return true;
  } catch {
    return false;
  }
}
function stringList(value) {
  return Array.isArray(value) ? value.filter(item => typeof item === 'string' && item.length > 0) : [];
}
function loadCache() {
  const raw = readRaw('data');
  if (!isPlainObject(raw) || !isIsoDate(raw.asOf) || raw.asOf < bundle.asOf || !Array.isArray(raw.rows) || !raw.rows.every(isValidRow)) {
    return null;
  }
  return { asOf: raw.asOf.slice(0, 10), rows: raw.rows };
}
function loadSaved() {
  const raw = readRaw('saved');
  const out = Object.create(null);
  if (!isPlainObject(raw)) return out;
  for (const [key, rows] of Object.entries(raw)) {
    if (!Array.isArray(rows)) continue;
    const valid = rows.filter(isValidRow);
    if (valid.length) out[key] = valid;
  }
  return out;
}
function loadAlert() {
  const raw = readRaw('alert');
  if (!isPlainObject(raw) || !isIsoDate(raw.due)) return null;
  return {
    known: stringList(raw.known),
    lastChecked: isIsoDate(raw.lastChecked) ? raw.lastChecked.slice(0, 10) : undefined,
    due: raw.due.slice(0, 10),
    unread: stringList(raw.unread),
  };
}
function loadScheduled() {
  const raw = readRaw('scheduled');
  if (!isPlainObject(raw)) return null;
  return {
    known: stringList(raw.known),
    lastChecked: isIsoDate(raw.lastChecked) ? raw.lastChecked.slice(0, 10) : undefined,
    unread: stringList(raw.unread),
  };
}

let data = loadCache() || bundle;
let saved = loadSaved();
let alertPref = loadAlert();
let scheduledPref = loadScheduled();
let view = 'explorer';
let type = 'lead';
let selected = '';
let renderedDetailId = '';
let visible = [];
let period = 90;
let query = '';
let refreshJob = null;
let pendingAlertCheck = false;
let pendingScheduledCheck = false;
let retryAfter = 0;
let snapshotPinned = false;
let alertPersistent = true;
let lastSavedPersistOK = true;
let cityGroups = groupRecords(data.rows);
let periodCache = { source: null, period: 0, start: '', groups: [] };

function setDataset(next) {
  data = next;
  cityGroups = groupRecords(data.rows);
  periodCache = { source: null, period: 0, start: '', groups: [] };
}
function getPeriodGroups() {
  const start = shiftDate(data.asOf, 1 - period);
  if (periodCache.source === data && periodCache.period === period && periodCache.start === start) {
    return periodCache;
  }
  const periodRows = data.rows.filter(r => {
    const day = r.issued_date.slice(0, 10);
    return day >= start && day <= data.asOf;
  });
  periodCache = { source: data, period, start, groups: groupRecords(periodRows) };
  return periodCache;
}
function persistAlert() {
  alertPersistent = alertPref ? write('alert', alertPref) : remove('alert');
  return alertPersistent;
}
function persistScheduled() {
  return scheduledPref ? write('scheduled', scheduledPref) : remove('scheduled');
}
const drawMap = setupMap(id => selectGroup(id, true));

function toast(message) {
  const el = $('toast');
  clearTimeout(toastTimer);
  if (toastRaf) cancelAnimationFrame(toastRaf);
  if (el.textContent === message && message) {
    el.textContent = '';
    toastRaf = requestAnimationFrame(() => {
      el.textContent = message;
      toastRaf = 0;
    });
  } else {
    el.textContent = message;
  }
  toastTimer = setTimeout(() => {
    el.textContent = '';
  }, 5500);
}
function bookmarked(g) {
  return hasOwn(saved, g.key);
}
function bookmarkButton(g) {
  const on = bookmarked(g);
  const label = (on ? 'Unsave ' : 'Save ') + g.name;
  return (
    '<button type="button" class="iconBtn ' +
    (on ? 'booked' : '') +
    '" data-save="' +
    esc(g.id) +
    '" aria-label="' +
    esc(label) +
    '" title="' +
    esc(label) +
    '" aria-pressed="' +
    on +
    '">' +
    icon('bookmark') +
    '</button>'
  );
}
function savedGroups() {
  return Object.entries(saved)
    .map(([key, rows]) => {
      const old = groupRecords(rows)[0];
      return cityGroups.find(g => g.key === key && g.lead) || cityGroups.find(g => g.key === key) || old;
    })
    .filter(Boolean);
}
function selectGroup(id, fromMap = false) {
  if (!visible.some(g => g.id === id)) return;
  selected = id;
  render(false, true);
  if (fromMap) {
    const active = $('list').querySelector('.selected');
    if (active) {
      $('list').scrollTop += active.getBoundingClientRect().top - $('list').getBoundingClientRect().top - $('list').clientHeight * 0.35;
    }
  }
}
function render(fit = false, reveal = false) {
  const savedView = view === 'saved';
  const { start, groups: periodGroups } = getPeriodGroups();
  const pool = savedView ? savedGroups() : periodGroups;
  const term = normFold(query);
  const displayedPool = pool.map(g => {
    const exact = term && g.records.find(e => normFold(e.row.permit_number) === term);
    if (!exact) return g;
    return { ...g, ...exact, records: [exact, ...g.records.filter(e => e !== exact)] };
  });
  const matches = displayedPool.filter(
    g =>
      !term ||
      g.records.some(({ row }) =>
        normFold([g.name, row.neighborhoods_analysis_boundaries, row.permit_number, row.description].join(' ')).includes(term)
      )
  );
  visible = savedView ? matches : matches.filter(g => g.lead === (type === 'lead'));
  if (!visible.some(g => g.id === selected)) {
    const featured = !savedView && data === bundle ? visible.find(g => (type === 'lead' ? '4138 3rd St' : '1192 Geneva Ave') === g.name) : null;
    selected = (featured || visible[0])?.id || '';
  }
  const current = visible.find(g => g.id === selected);
  const savedTotal = Object.keys(saved).length;
  $('explorer').setAttribute('aria-pressed', String(!savedView));
  $('saved').setAttribute('aria-pressed', String(savedView));
  $('savedCount').textContent = savedTotal || '';
  $('title').textContent = savedView ? 'Saved café leads' : 'Café permit explorer';
  $('subtitle').textContent = savedView
    ? 'Your shortlist of addresses for wholesale outreach.'
    : 'Find future café customers in San Francisco’s building permits.';
  $('listTitle').textContent = savedView ? 'Your shortlist' : 'Permit leads';
  $('tabs').hidden = savedView;
  $('period').parentElement.hidden = savedView;
  $('leadsTab').setAttribute('aria-pressed', String(type === 'lead'));
  $('excludedTab').setAttribute('aria-pressed', String(type === 'excluded'));
  $('leadsTab').querySelector('span').textContent = matches.filter(g => g.lead).length;
  $('excludedTab').querySelector('span').textContent = matches.filter(g => !g.lead).length;
  $('listMeta').textContent =
    visible.length +
    ' ' +
    (visible.length === 1 ? 'address' : 'addresses') +
    (savedView ? ' saved' : ' · ' + shortDate(start) + ' – ' + shortDate(data.asOf, true));
  $('list').innerHTML =
    visible
      .map(g => {
        const badge =
          savedView && !g.lead
            ? '<span class="rowStatus">Excluded · ' + esc(g.finding.label) + '</span>'
            : g.lead && g.hasConflict
              ? '<span class="rowStatus">Check other permit</span>'
              : '';
        return (
          '<div class="result ' +
          (g.id === selected ? 'selected' : '') +
          '"><button type="button" class="rowBtn" data-row="' +
          esc(g.id) +
          '" aria-pressed="' +
          (g.id === selected) +
          '"><strong>' +
          esc(g.name) +
          '</strong><small>' +
          esc(g.row.neighborhoods_analysis_boundaries || 'San Francisco') +
          '</small><time>Issued ' +
          shortDate(g.row.issued_date, true) +
          (g.records.length > 1 ? ' · ' + g.records.length + ' permits' : '') +
          '</time>' +
          badge +
          '</button>' +
          (g.lead || bookmarked(g) ? bookmarkButton(g) : '') +
          '</div>'
        );
      })
      .join('') ||
    '<div class="empty"><strong>' +
      (savedView && !savedTotal ? 'Your shortlist is empty' : 'No matching addresses') +
      '</strong>' +
      (savedView && !savedTotal ? 'Bookmark a café lead to keep it here.' : 'Try another search or a wider period.') +
      '</div>';
  $('dataDate').textContent = (data === bundle ? 'Bundled snapshot' : 'City data checked') + ' · ' + shortDate(data.asOf, true);
  $('replay').hidden = data === bundle;
  const hasLeads = visible.some(g => g.lead);
  const hasExcluded = visible.some(g => !g.lead);
  const onlyExcluded = (!savedView && type === 'excluded') || (savedView && hasExcluded && !hasLeads);
  $('legendType').textContent = onlyExcluded ? 'Excluded permit' : 'Café lead';
  document.querySelector('.legend').classList.toggle('excluded', onlyExcluded);
  $('legendExcluded').hidden = !(savedView && hasLeads && hasExcluded);
  drawMap(visible, selected, fit, reveal);
  renderDetail(current);
  renderAlertNotice();
}
function renderDetail(g) {
  const detailEl = $('detail');
  if (!g) {
    renderedDetailId = '';
    detailEl.innerHTML = '<div class="empty"><strong>No permit selected</strong>Select an address to see its city record.</div>';
    return;
  }
  const keepOpen = renderedDetailId === g.id && Boolean(detailEl.querySelector('details')?.open);
  renderedDetailId = g.id;
  const { row, finding } = g;
  const related = g.records
    .slice(1)
    .map(
      ({ row: r }) =>
        '<li><a href="' +
        esc(cityRecord(r)) +
        '" target="_blank" rel="noopener noreferrer">' +
        esc(r.permit_number) +
        '</a> · ' +
        shortDate(r.issued_date, true) +
        '</li>'
    )
    .join('');
  const excludedEntries = g.lead && Array.isArray(g.relatedExcluded) ? g.relatedExcluded : [];
  const excludedList = excludedEntries
    .map(
      ({ row: r, finding: f }) =>
        '<li><a href="' +
        esc(cityRecord(r)) +
        '" target="_blank" rel="noopener noreferrer">' +
        esc(r.permit_number) +
        '</a> · ' +
        shortDate(r.issued_date, true) +
        ' · ' +
        esc(f.label) +
        ' (' +
        esc(r.status || 'unreported') +
        ')</li>'
    )
    .join('');
  const conflictNote = g.hasConflict
    ? '<p class="conflictNote" role="note">This address also has an inactive, unissued, completed, or change-of-use permit. Review permit details before outreach.</p>'
    : '';
  detailEl.innerHTML =
    '<div class="detailHeading"><p class="eyeline">Selected permit</p><h2>' +
    esc(g.name) +
    '</h2><p class="meta">' +
    esc(row.neighborhoods_analysis_boundaries || 'San Francisco') +
    ' · Issued ' +
    shortDate(row.issued_date, true) +
    (g.coords ? '' : ' · Location unavailable') +
    '</p><div class="detailActions"><a class="button primary" href="' +
    esc(cityRecord(row)) +
    '" target="_blank" rel="noopener noreferrer">' +
    icon('external') +
    'View city record</a>' +
    (g.lead || bookmarked(g) ? bookmarkButton(g) : '') +
    '</div></div>' +
    '<div class="evidence"><p class="eyeline">' +
    (g.lead ? 'Opening type' : 'Reason excluded') +
    '</p><h3>' +
    esc(finding.label) +
    '</h3><blockquote>“' +
    esc(finding.quote) +
    '”</blockquote>' +
    conflictNote +
    '<details' +
    (keepOpen ? ' open' : '') +
    '><summary>Permit evidence and details</summary><p>' +
    esc(finding.reason) +
    '</p><p><b>Permit ' +
    esc(row.permit_number) +
    '</b> · City status: ' +
    esc(row.status || 'unreported') +
    '</p><p>' +
    esc(row.description) +
    '</p>' +
    (related ? '<p><b>Other matching permits at this address</b></p><ul>' + related + '</ul>' : '') +
    (excludedList ? '<p><b>Other (excluded) permits at this address</b></p><ul>' + excludedList + '</ul>' : '') +
    '</details></div>';
}
function saveGroup(id) {
  const g = visible.find(x => x.id === id);
  if (!g) return;
  if (lastSavedPersistOK) saved = loadSaved();
  const was = bookmarked(g);
  if (was) {
    delete saved[g.key];
  } else {
    const full = cityGroups.find(x => x.id === g.id) || g;
    saved[g.key] = full.records.map(e => e.row);
  }
  const ok = write('saved', saved);
  lastSavedPersistOK = ok;
  render();
  toast(ok ? (was ? 'Removed from saved leads.' : g.name + ' saved.') : 'Saved for this session. Browser storage is unavailable.');
}
function changeView(next) {
  view = next;
  query = '';
  $('query').value = '';
  selected = '';
  render(true);
  $('list').scrollTop = 0;
}
$('explorer').onclick = () => changeView('explorer');
$('saved').onclick = () => changeView('saved');
$('home').onclick = e => {
  e.preventDefault();
  type = 'lead';
  changeView('explorer');
};
for (const [element, value] of [
  ['leadsTab', 'lead'],
  ['excludedTab', 'excluded'],
]) {
  $(element).onclick = () => {
    type = value;
    selected = '';
    query = '';
    $('query').value = '';
    render(true);
    const listEl = $('list');
    const row = listEl.querySelector('.selected');
    if (row) {
      listEl.scrollTop += row.getBoundingClientRect().top - listEl.getBoundingClientRect().top;
    } else {
      listEl.scrollTop = 0;
    }
  };
}
$('query').oninput = e => {
  query = e.target.value;
  render(true);
  $('list').scrollTop = 0;
};
$('period').onchange = e => {
  period = Number(e.target.value);
  render(true);
};
for (const host of [$('list'), $('detail')]) {
  host.addEventListener('click', e => {
    const save = e.target.closest('[data-save]');
    const row = e.target.closest('[data-row]');
    if (save) {
      const id = save.dataset.save;
      const prevIndex = visible.findIndex(x => x.id === id);
      saveGroup(id);
      const sameBtn = [...host.querySelectorAll('[data-save]')].find(el => el.dataset.save === id);
      if (sameBtn) {
        sameBtn.focus({ preventScroll: true });
      } else if (host === $('list')) {
        const rows = [...host.querySelectorAll('.rowBtn')];
        const fallback = rows[Math.min(prevIndex, rows.length - 1)] || $('query');
        fallback?.focus({ preventScroll: true });
      } else {
        $('detail').focus({ preventScroll: true });
      }
    } else if (row) {
      selectGroup(row.dataset.row);
      $('list').querySelector('.selected .rowBtn')?.focus({ preventScroll: true });
      if (matchMedia('(max-width:690px)').matches) $('detail').scrollIntoView({ block: 'center' });
    }
  });
}
function currentKeys() {
  return cityGroups.filter(g => g.lead).map(g => g.key);
}
function recordAlertCheck(asOf) {
  if (!alertPref) return null;
  const keys = currentKeys();
  const known = new Set(alertPref.known || []);
  const fresh = keys.filter(k => !known.has(k));
  alertPref = {
    known: keys,
    lastChecked: asOf,
    due: shiftDate(asOf, 7),
    unread: [...new Set([...(alertPref.unread || []), ...fresh])].filter(k => keys.includes(k)),
  };
  persistAlert();
  if (scheduledPref) {
    scheduledPref = { known: keys, lastChecked: asOf, unread: scheduledPref.unread.filter(k => keys.includes(k)) };
    persistScheduled();
  }
  return fresh.length;
}
function recordScheduledCheck(asOf) {
  const keys = currentKeys();
  const prev = scheduledPref;
  const known = new Set(prev?.known || []);
  const cutoff = shiftDate(asOf, -6);
  const fresh = cityGroups
    .filter(g => g.lead && !known.has(g.key) && (prev?.lastChecked ? true : g.row.issued_date.slice(0, 10) >= cutoff))
    .map(g => g.key);
  scheduledPref = {
    known: keys,
    lastChecked: asOf,
    unread: [...new Set([...(prev?.unread || []), ...fresh])].filter(k => keys.includes(k)),
  };
  persistScheduled();
  return fresh.length;
}
function formatRefreshError(err) {
  const copy = ' Showing the ' + shortDate(data.asOf, true) + ' copy.';
  if (err?.code === 'timeout') return 'DataSF timed out.' + copy;
  if (err?.code === 'http' && err.status === 429) return 'DataSF rate limit reached (HTTP 429).' + copy;
  if (err?.code === 'http') return 'DataSF returned HTTP ' + err.status + '.' + copy;
  if (err?.code === 'schema') return 'DataSF returned an unexpected response.' + copy;
  if (err?.code === 'limit') return 'DataSF returned too many records to load.' + copy;
  return 'DataSF is unavailable.' + copy;
}
async function refresh({ alertCheck = false, scheduledCheck = false } = {}) {
  pendingAlertCheck = pendingAlertCheck || alertCheck;
  pendingScheduledCheck = pendingScheduledCheck || scheduledCheck;
  if (refreshJob) return refreshJob;
  $('refreshBtn').disabled = true;
  $('refreshBtn').innerHTML = icon('refresh') + 'Checking…';
  refreshJob = (async () => {
    try {
      const asOf = sfToday();
      const rows = await fetchRecent(asOf);
      snapshotPinned = false;
      setDataset({ rows, asOf });
      if (!write('data', data)) remove('data');
      const runAlert = Boolean(alertPref && (pendingAlertCheck || alertPref.due <= asOf));
      const runScheduled = pendingScheduledCheck && !runAlert;
      pendingAlertCheck = false;
      pendingScheduledCheck = false;
      const n = runAlert ? recordAlertCheck(asOf) : runScheduled ? recordScheduledCheck(asOf) : null;
      render(true);
      toast(n == null ? 'City data refreshed.' : n + ' new café ' + (n === 1 ? 'address' : 'addresses') + ' since your last alert check.');
      return true;
    } catch (err) {
      pendingAlertCheck = false;
      pendingScheduledCheck = false;
      retryAfter = Date.now() + 30 * 60 * 1000;
      toast(formatRefreshError(err));
      return false;
    } finally {
      $('refreshBtn').disabled = false;
      $('refreshBtn').innerHTML = icon('refresh') + 'Refresh data';
      refreshJob = null;
      if ($('dialog').open) renderAlertDialog();
    }
  })();
  return refreshJob;
}
$('refreshBtn').onclick = () => refresh();
function replay() {
  snapshotPinned = true;
  setDataset(bundle);
  type = 'lead';
  period = 90;
  $('period').value = '90';
  changeView('explorer');
}
$('replay').onclick = replay;
function renderAlertNotice() {
  $('alertBtn').querySelector('.activeDot').hidden = !alertPref;
  const unread = [...new Set([...(alertPref?.unread || []), ...(scheduledPref?.unread || [])])];
  const groups = snapshotPinned ? [] : cityGroups.filter(g => g.lead && unread.includes(g.key));
  const notice = $('alertNotice');
  notice.hidden = !groups.length;
  if (!groups.length) {
    notice.textContent = '';
    return;
  }
  notice.innerHTML =
    '<strong>Weekly alert</strong> · ' +
    groups.length +
    ' new café ' +
    (groups.length === 1 ? 'address' : 'addresses') +
    ' · ' +
    groups.map(g => '<button type="button" data-alert-key="' + esc(g.key) + '">' + esc(g.name) + '</button>').join(' ') +
    ' <button type="button" id="dismissAlert">Dismiss</button>';
  notice.querySelectorAll('[data-alert-key]').forEach(b => {
    b.onclick = () => {
      view = 'explorer';
      type = 'lead';
      period = 90;
      $('period').value = '90';
      query = '';
      $('query').value = '';
      selected = 'lead:' + b.dataset.alertKey;
      render(true);
    };
  });
  $('dismissAlert').onclick = () => {
    if (alertPref) {
      alertPref.unread = [];
      persistAlert();
    }
    if (scheduledPref) {
      scheduledPref.unread = [];
      persistScheduled();
    }
    renderAlertNotice();
  };
}
function renderAlertDialog() {
  const on = Boolean(alertPref);
  $('alertBody').innerHTML =
    '<p>Track newly matched café addresses across San Francisco. The explorer checks DataSF every seven days while open and catches up on your next visit.</p>' +
    (on
      ? '<p><b>' +
        (alertPersistent ? 'Alert saved on this device.' : 'Session-only alert. Browser storage is unavailable.') +
        '</b><br>Next check ' +
        shortDate(alertPref.due, true) +
        '.</p><div class="actions"><button type="button" class="button primary" id="checkAlert">Check now</button><button type="button" class="button outline" id="calBtn">Calendar reminder</button></div><p class="secondary">On Windows, open <b>Weekly alerts.cmd</b> beside this app to schedule a Monday check with the browser closed.</p><button type="button" class="linkBtn" id="stopAlert">Turn off in-app alert</button>'
      : '<div class="actions"><button type="button" class="button primary" id="enableAlert">' +
        icon('bell') +
        'Save weekly alert</button></div>') +
    '<p class="secondary">Matches use permit descriptions and city status. An issued permit signals planned work. Opening dates require follow-up.</p>';
  if (on) {
    if (!alertPersistent) {
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'button outline';
      retry.textContent = 'Retry saving';
      retry.onclick = () => {
        persistAlert();
        renderAlertDialog();
      };
      $('alertBody').querySelector('.actions').append(retry);
    }
    $('checkAlert').disabled = Boolean(refreshJob);
    $('checkAlert').onclick = () => {
      $('checkAlert').disabled = true;
      refresh({ alertCheck: true });
    };
    $('calBtn').onclick = calendarReminder;
    $('stopAlert').onclick = () => {
      alertPref = null;
      persistAlert();
      renderAlertDialog();
      renderAlertNotice();
      toast('In-app alert turned off.');
    };
  } else {
    $('enableAlert').onclick = () => {
      alertPref = { known: currentKeys(), lastChecked: data.asOf, due: shiftDate(sfToday(), 7), unread: [] };
      persistAlert();
      renderAlertDialog();
      renderAlertNotice();
      toast(alertPersistent ? 'Weekly café alert saved.' : 'Browser storage is unavailable. This alert lasts for this session.');
    };
  }
}
function foldIcsLine(line) {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;
  const parts = [];
  let current = '';
  let bytes = 0;
  let limit = 75;
  for (const ch of line) {
    const chBytes = encoder.encode(ch).length;
    if (bytes + chBytes > limit && current) {
      parts.push(current);
      current = ' ' + ch;
      bytes = 1 + chBytes;
    } else {
      current += ch;
      bytes += chBytes;
    }
  }
  if (current) parts.push(current);
  return parts.join('\r\n');
}
function calendarReminder() {
  if (!alertPref) return;
  const day = alertPref.due.replaceAll('-', '');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Before the Sign Goes Up//Cafe alerts//EN',
    'BEGIN:VEVENT',
    'UID:cafe-permit-review@beforethesign.local',
    'DTSTAMP:' + stamp,
    'DTSTART:' + day + 'T090000',
    'DURATION:PT10M',
    'RRULE:FREQ=WEEKLY',
    'SUMMARY:Review San Francisco café leads',
    'DESCRIPTION:Open Before the Sign Goes Up and check your weekly café alert.',
    'BEGIN:VALARM',
    'TRIGGER:PT0M',
    'ACTION:DISPLAY',
    'DESCRIPTION:Review café permits',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ].map(foldIcsLine);
  const url = URL.createObjectURL(new Blob([lines.join('\r\n') + '\r\n'], { type: 'text/calendar;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'Weekly café permit review.ics';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
$('alertBtn').onclick = () => {
  renderAlertDialog();
  $('dialog').showModal();
};
$('closeDialog').onclick = () => $('dialog').close();
$('dialog').addEventListener('click', e => {
  if (e.target !== $('dialog')) return;
  const r = $('dialog').getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) $('dialog').close();
});
function checkDue() {
  if (!snapshotPinned && alertPref && alertPref.due <= sfToday() && !document.hidden && !refreshJob && Date.now() >= retryAfter) {
    refresh({ alertCheck: true });
  }
}
function handleHash() {
  if (location.hash === '#snapshot') {
    replay();
    return;
  }
  if (!location.hash.startsWith('#weekly-check')) return;
  try {
    history.replaceState(null, '', location.pathname + location.search);
  } catch {}
  refresh({ alertCheck: Boolean(alertPref), scheduledCheck: !alertPref });
}
if (location.hash === '#snapshot') {
  replay();
} else {
  render(true);
  handleHash();
}
checkDue();
window.addEventListener('hashchange', handleHash);
window.addEventListener('storage', e => {
  if ((!e.key || e.key === PREFIX + 'data') && !snapshotPinned) {
    setDataset(loadCache() || bundle);
    render();
  }
  if (!e.key || e.key === PREFIX + 'saved') {
    saved = loadSaved();
    render();
  }
  if (!e.key || e.key === PREFIX + 'alert') {
    alertPref = loadAlert();
    renderAlertNotice();
    if ($('dialog').open) renderAlertDialog();
  }
  if (!e.key || e.key === PREFIX + 'scheduled') {
    scheduledPref = loadScheduled();
    renderAlertNotice();
  }
});
window.addEventListener('focus', checkDue);
document.addEventListener('visibilitychange', checkDue);
setInterval(checkDue, 60000);
