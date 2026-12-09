'use strict';

const CITY_API = 'https://data.sf.gov/resource/i98e-djp9.json';
const FIELDS = 'record_id,permit_number,street_number,street_number_suffix,street_name,street_suffix,unit,unit_suffix,description,issued_date,status,neighborhoods_analysis_boundaries,location,existing_use,proposed_use,block,lot';
const CANDIDATE_WORDS = ['cafe', 'café', 'coffee', 'bakery', 'restaurant'];
const MAX_PAGES = 20;
const STREET_SUFFIXES = {
  al: 'Aly',
  av: 'Ave',
  bl: 'Blvd',
  cr: 'Cir',
  ct: 'Ct',
  dr: 'Dr',
  ex: 'Expy',
  hy: 'Hwy',
  ln: 'Ln',
  pk: 'Park',
  pl: 'Pl',
  pz: 'Plz',
  rd: 'Rd',
  rw: 'Row',
  sq: 'Sq',
  st: 'St',
  sw: 'Stwy',
  tr: 'Ter',
  wy: 'Way',
};
const SF_BOUNDS = { minLng: -122.56, maxLng: -122.34, minLat: 37.69, maxLat: 37.84 };

function cleanText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}
function cmpStr(a, b) {
  const sa = String(a ?? '');
  const sb = String(b ?? '');
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}
function isIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:$|[T\s])/.test(value)) return false;
  const day = value.slice(0, 10);
  const parsed = new Date(day + 'T12:00:00Z');
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day;
}
function isSfCoords(coords) {
  return (
    Array.isArray(coords) &&
    coords.length === 2 &&
    coords.every(Number.isFinite) &&
    coords[0] >= SF_BOUNDS.minLng &&
    coords[0] <= SF_BOUNDS.maxLng &&
    coords[1] >= SF_BOUNDS.minLat &&
    coords[1] <= SF_BOUNDS.maxLat
  );
}
function isValidRow(row) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return false;
  const hasId = (typeof row.record_id === 'string' || typeof row.record_id === 'number') && cleanText(row.record_id) !== '';
  const hasPermit = (typeof row.permit_number === 'string' || typeof row.permit_number === 'number') && cleanText(row.permit_number) !== '';
  return hasId && hasPermit && isIsoDate(row.issued_date) && typeof row.description === 'string';
}
function sfToday(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
function shiftDate(date, days) {
  const value = new Date(date.slice(0, 10) + 'T12:00:00Z');
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
function shortDate(date, year = false) {
  if (!isIsoDate(date)) return 'Unknown date';
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' }).format(
    new Date(date.slice(0, 10) + 'T12:00:00Z')
  );
}
function fold(text) {
  return String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}
function normFold(text) {
  return fold(text).replace(/\s+/g, ' ').trim();
}
function address(row) {
  const num = cleanText(row.street_number);
  const numSuffix = cleanText(row.street_number_suffix);
  const house = num && numSuffix ? (/^\d/.test(numSuffix) ? num + ' ' + numSuffix : num + numSuffix) : num || numSuffix;
  const street = cleanText(row.street_name).replace(/^0+(?=\d)/, '');
  const rawSuffix = cleanText(row.street_suffix);
  const suffix = STREET_SUFFIXES[rawSuffix.toLowerCase()] || rawSuffix;
  const base = [house, street, suffix].filter(Boolean).join(' ');
  if (!base) return 'Unspecified address';
  const unitPart = cleanText(row.unit);
  const unitSuffix = cleanText(row.unit_suffix);
  const unit = unitPart && unitSuffix ? (/^\d/.test(unitSuffix) ? unitPart + ' ' + unitSuffix : unitPart + unitSuffix) : unitPart || unitSuffix;
  if (!unit) return base;
  return /^(?:#|unit\b|ste\b|suite\b|apt\b|fl\b)/i.test(unit) ? base + ', ' + unit : base + ', Unit ' + unit;
}
function cityRecord(row) {
  return CITY_API + '?record_id=' + encodeURIComponent(String(row.record_id));
}

const FOOD_SRC = '(?:restaurant|cafeteria|cafe|coffee\\s+shop|coffeehouse)';
const NON_FOOD_DEST =
  '(?:pet\\s+grooming|animal\\s+(?:care|hospital|boarding)|veterinar\\w*|office|medical|dental|clinic|child\\s*care|day\\s*care|school|dwelling|residen\\w*|apartment|condo|housing|salon|barber\\w*|spa|gym|fitness|yoga|studio|retail(?!\\s+food)|clothing|boutique|gallery|bank|laundromat|pharmacy|workshop|warehouse|storage)';
const CHANGE_AWAY_RE = new RegExp(
  '(?:\\bfrom\\s+(?:(?:an?|the|existing|\\(e\\))\\s+){0,3}' +
    FOOD_SRC +
    '\\b[^.;]{0,90}?\\bto\\s+(?:(?:an?|the|new|\\(n\\)|proposed|\\w+)\\s+){0,3}' +
    NON_FOOD_DEST +
    '\\b)' +
    '|(?:\\bconvert(?:ing|ed)?\\s+(?:(?:an?|the|existing|\\(e\\))\\s+){0,3}' +
    FOOD_SRC +
    '\\b[^.;]{0,70}?\\binto\\s+(?:(?:an?|the|new|\\(n\\)|proposed|\\w+)\\s+){0,3}' +
    NON_FOOD_DEST +
    '\\b)' +
    '|(?:\\bremove\\s+scope\\s+of\\s+work\\s+from\\s+' +
    FOOD_SRC +
    '\\b)'
);
const FOOD_WORD_RE = /\b(?:restaurant|cafeteria|cafe|coffee\s+shop|coffeehouse|coffee|bakery|espresso)\b/;
const INACTIVE_STATUS_RE = /cancel|withdraw|revok|expir|suspend|disapprov|denied|abandon/;
const COMPLETE_STATUS_RE = /\bcomplete[dt]?\b/;
const ACTIVE_STATUS_RE = /\b(?:issued|reinstated)\b/;
const PUBLIC_CAFE_RE = /\b(?:new|proposed|\(n\))\s+(?:public|retail|ground[- ]floor)\s+(?:cafe|coffee\s+shop|coffeehouse)\b/;
const INTERNAL_ONLY_RE = /\b(?:employee\s+cafeteria|office\s+(?:pantry|break\s*room)|for\s+(?:building\s+)?(?:employees|staff|tenants)\s+only|employee[- ]only\s+(?:cafe|coffee|break))\b/;
const REPAIR_ONLY_RE = /\b(?:repair(?:s)?\s+only|in-kind\s+repair(?:s)?|like-for-like)\b/;
const MAINTENANCE_RE =
  /\b(?:employee\s+cafeteria|coffee\s+station|office\s+(?:pantry|break\s*room)|coffee\s+counter\s+replacement|repair(?:s)?\s+only|in-kind\s+repair(?:s)?|restoration\s+and\s+repair(?:s)?|(?:after|due\s+to)\s+(?:fire|water|vandalism)(?:\s+damage)?|normal\s+wear\s+and\s+tear|like-for-like|replac(?:e|ing)\s+(?:(?:\(e\)|an?|existing|old|damaged|deteriorated|broken|exterior|interior|commercial)\s+){0,3}(?:oven|cabinets?|doors?|windows?|equipment|appliances?|water\s+heater)|exhaust\s+fan\s+to\s+reduce\s+odor)\b/;
const NEW_CAFE_RE =
  /\b(?:new|proposed|\(n\))\s+(?:(?:specialty|retail|public|artisan|boutique|gelato|espresso|bakery|tea|matcha|pastry|and)\s+|&\s+|\/\s*){0,5}(?:cafe|coffee\s+shop|coffeehouse)\b/;
const CONVERSION_RE =
  /\b(?:(?:change\s+of\s+(?:use|occupancy)|convert(?:ing|ed|s)?|conversion)[^.;]{0,70}|(?:tenant\s+improvement|t\.?i\.?)\s+of\s+(?:an?\s+)?(?:\(e\)\s+|existing\s+)?(?:commercial|retail|store(?:front)?|office|vacant|empty|shell|bakery|warehouse|workshop)[^.;]{0,60}|(?:prepare|build(?:\s*-?\s*out)?)\s+[^.;]{0,80}|from\s+(?:an?\s+)?(?:\(e\)\s+|existing\s+)?(?:store(?:front)?|retail|commercial|office|bakery|restaurant|salon|bank|shop|vacant|empty)[^.;]{0,60})\s+(?:to|into)\s+(?:(?:an?|the|new|\(n\)|tea\s+and|tea\s*&\s*)\s*){0,2}(?:cafe|coffee\s+shop|coffeehouse)\b|\b(?:cafe|coffee\s+shop|coffeehouse)\s+(?:reopening\s+)?(?:in|at|into)\s+(?:an?\s+)?(?:existing\s+)?(?:vacant|empty)\b|\b(?:cafe|coffee\s+shop|coffeehouse)\b[^.;]{0,50}\b(?:warm|cold)\s+shell\b/;
const COUNTER_RE =
  /\bcoffee\s*(?:&|and)\s*bakery\s+service\b|\b(?:new|proposed|\(n\)|add(?:ing)?)\b[^.;]{0,35}\bcoffee\s+counter\b[^.;]{0,30}\b(?:vacant|empty|retail|store|market|grocery|bakery)\b|\b(?:empty|vacant)\b[^.;]{0,180}(?:\.[^.;]{0,120})?\bfood\s+service\s+equipment\s+for\s+coffee\b/;
const NEGATION_BEFORE_RE =
  /\b(?:no|not|without|cancel(?:l?ed|l?ing|s)?|remov(?:e|es|ed|ing)|demo(?:lish(?:es|ed|ing)?)?|delet(?:e|ed|ing)|eliminat(?:e|ed|ing)|exclud(?:e|ed|ing)|existing|\(e\))\s+(?:(?:a|an|the|any)\s+)?$/;
const REMOVAL_AFTER_RE = /^\s+(?:sign\s+removal|awning\s+removal|demolition|removal)\b/;
const ABBREV_END_RE = /(?:\bt\.i\.|\bno\.|\bste\.|\bsq\.?\s*ft\)?\.|\bft\)?\.|\bmech\.|\bbldg\.|\be\.g\.|\bi\.e\.|\bapprox\.)$/i;

function matchUnnegated(text, regex) {
  const global = new RegExp(regex.source, 'g');
  let m;
  while ((m = global.exec(text)) !== null) {
    const clauseStart = Math.max(text.lastIndexOf('.', m.index), text.lastIndexOf(';', m.index), text.lastIndexOf('!', m.index), text.lastIndexOf('?', m.index)) + 1;
    const before = text.slice(Math.max(clauseStart, m.index - 40), m.index);
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 28);
    if (!NEGATION_BEFORE_RE.test(before) && !REMOVAL_AFTER_RE.test(after)) return true;
  }
  return false;
}
function splitSentences(text) {
  const sentences = [];
  for (const part of cleanText(text).split(/(?<=[.!?])\s+/)) {
    if (!part) continue;
    const last = sentences.length - 1;
    if (last >= 0 && ABBREV_END_RE.test(sentences[last])) sentences[last] += ' ' + part;
    else sentences.push(part);
  }
  return sentences;
}
function classify(row) {
  const d = normFold(row.description);
  const status = normFold(row.status);
  const exUse = normFold(row.existing_use);
  const propUse = normFold(row.proposed_use);
  function decision(lead, label, reason, evidence, rank = 5, conflict = false) {
    const sentences = splitSentences(row.description);
    const sentence = evidence ? sentences.find(s => evidence.test(normFold(s))) : null;
    return { lead, label, reason, quote: (sentence || cleanText(row.description)).trim(), rank, conflict };
  }
  if (INACTIVE_STATUS_RE.test(status)) {
    return decision(false, 'Inactive permit', 'The current city status removes this permit from active leads.', FOOD_WORD_RE, 5, true);
  }
  const useLeftFood = /food\/beverage/.test(exUse) && propUse && !/food\/beverage/.test(propUse) && FOOD_WORD_RE.test(d);
  if (CHANGE_AWAY_RE.test(d) || useLeftFood || (/animal sale or care/.test(propUse) && /\b(?:restaurant|cafe|coffee\s+shop)\b/.test(d))) {
    return decision(false, 'Change away from food service', 'The permit describes the former use. The new occupant serves a different market.', CHANGE_AWAY_RE, 0, true);
  }
  if (COMPLETE_STATUS_RE.test(status)) {
    return decision(false, 'Completed work', 'The city marks this work complete. It falls outside the active opening search.', FOOD_WORD_RE, 5, true);
  }
  if (status && !ACTIVE_STATUS_RE.test(status)) {
    return decision(false, 'Not currently issued', 'The permit status is not currently issued, so it is held out of active leads.', FOOD_WORD_RE, 5, true);
  }
  const isPublicCafe = matchUnnegated(d, PUBLIC_CAFE_RE);
  if (!isPublicCafe && (INTERNAL_ONLY_RE.test(d) || (/\boffice\b/.test(propUse) && !/food\/beverage/.test(propUse)))) {
    return decision(false, 'Existing use or maintenance', 'The scope describes an internal office space or employee amenity rather than a public café.', INTERNAL_ONLY_RE.test(d) ? INTERNAL_ONLY_RE : FOOD_WORD_RE);
  }
  if (REPAIR_ONLY_RE.test(d)) {
    return decision(false, 'Existing use or maintenance', 'The scope describes in-kind maintenance, repair, or like-for-like replacement.', REPAIR_ONLY_RE);
  }
  if (matchUnnegated(d, NEW_CAFE_RE)) {
    return decision(true, 'New café', 'The permit explicitly describes a new café.', NEW_CAFE_RE, 0);
  }
  if (matchUnnegated(d, CONVERSION_RE)) {
    return decision(true, 'Café conversion', 'The work creates a coffee-serving space in a former use, vacant unit, or shell.', CONVERSION_RE, 1);
  }
  if (matchUnnegated(d, COUNTER_RE)) {
    return decision(true, 'Coffee counter', 'The permit adds coffee service or a coffee counter to a retail or vacant space.', /\bcoffee\b/, 2);
  }
  if (MAINTENANCE_RE.test(d)) {
    return decision(false, 'Existing use or maintenance', 'The scope describes an internal amenity, repair, or equipment replacement.', MAINTENANCE_RE);
  }
  if (/\b(?:cafe|coffee\s+shop|coffeehouse|coffee|bakery|espresso)\b/.test(d)) {
    return decision(false, 'Opening unconfirmed', 'Coffee, espresso, or bakery work is mentioned, but the description does not establish a new public café.', /\b(?:cafe|coffee\s+shop|coffeehouse|coffee|bakery|espresso)\b/);
  }
  if (/\brestaurant\b/.test(d)) {
    return decision(false, 'Restaurant only', 'The description does not establish a new café or coffee counter.', /\brestaurant\b/);
  }
  return decision(false, 'Other permit', 'The description does not establish a new café or coffee counter.');
}
function compareEntries(a, b) {
  return (
    cmpStr(b.row.issued_date, a.row.issued_date) ||
    a.finding.rank - b.finding.rank ||
    cmpStr(b.row.record_id, a.row.record_id)
  );
}
function groupRecords(rows) {
  const groups = new Map();
  for (const row of rows) {
    if (!isValidRow(row)) continue;
    const finding = classify(row);
    const name = address(row);
    const key = normFold(name === 'Unspecified address' ? String(row.record_id) : name);
    const id = (finding.lead ? 'lead:' : 'excluded:') + key;
    if (!groups.has(id)) groups.set(id, { id, key, name, lead: finding.lead, records: [], relatedExcluded: [], hasConflict: false });
    groups.get(id).records.push({ row, finding });
  }
  for (const g of groups.values()) {
    g.records.sort(compareEntries);
    Object.assign(g, g.records[0]);
    g.coords = g.records.map(e => e.row.location?.coordinates).find(isSfCoords);
  }
  for (const g of groups.values()) {
    if (!g.lead) continue;
    const counterpart = groups.get('excluded:' + g.key);
    if (counterpart) {
      g.relatedExcluded = counterpart.records.slice();
      g.hasConflict = g.relatedExcluded.some(e => e.finding.conflict);
    }
  }
  return [...groups.values()].sort(
    (a, b) => a.finding.rank - b.finding.rank || cmpStr(b.row.issued_date, a.row.issued_date) || a.name.localeCompare(b.name)
  );
}
function apiError(code, message, status) {
  const err = new Error(message);
  err.code = code;
  if (status != null) err.status = status;
  return err;
}
async function fetchRecent(asOf) {
  if (!isIsoDate(asOf)) throw apiError('invalid-date', 'Invalid reference date');
  const first = shiftDate(asOf, -89);
  const end = shiftDate(asOf, 1);
  const clause = CANDIDATE_WORDS.map(w => "lower(description) like '%" + w + "%'").join(' or ');
  const query = new URLSearchParams({
    $select: FIELDS,
    $where: "issued_date >= '" + first + "T00:00:00' and issued_date < '" + end + "T00:00:00' and (" + clause + ')',
    $order: 'issued_date desc,record_id',
    $limit: '1000',
  });
  const records = new Map();
  for (let pageIndex = 0; pageIndex < MAX_PAGES; pageIndex++) {
    query.set('$offset', String(pageIndex * 1000));
    let res;
    try {
      res = await fetch(CITY_API + '?' + query, { signal: AbortSignal.timeout(22000), cache: 'no-store' });
    } catch (err) {
      if (err && (err.name === 'TimeoutError' || err.name === 'AbortError')) throw apiError('timeout', 'DataSF request timed out');
      throw apiError('network', 'DataSF request failed');
    }
    if (!res.ok) throw apiError('http', 'DataSF returned ' + res.status, res.status);
    let page;
    try {
      page = await res.json();
    } catch {
      throw apiError('schema', 'Unexpected DataSF JSON');
    }
    if (!Array.isArray(page) || page.some(r => !isValidRow(r))) throw apiError('schema', 'Unexpected DataSF response');
    for (const r of page) records.set(String(r.record_id), r);
    if (page.length < 1000) return [...records.values()];
  }
  throw apiError('limit', 'DataSF response exceeded page limit');
}
