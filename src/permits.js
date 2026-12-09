const CITY_API = 'https://data.sf.gov/resource/i98e-djp9.json';
const FIELDS = 'record_id,permit_number,street_number,street_number_suffix,street_name,street_suffix,description,issued_date,status,neighborhoods_analysis_boundaries,location,existing_use,proposed_use,block,lot';
const CANDIDATE_WORDS = ['cafe','café','coffee','bakery','restaurant'];
function sfToday(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {timeZone:'America/Los_Angeles', year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
}
function shiftDate(date, days) {
  const value = new Date(date + 'T12:00:00Z');
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
function shortDate(date, year = false) {
  return new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',...(year ? {year:'numeric'} : {}),timeZone:'UTC'}).format(new Date(date.slice(0,10)+'T12:00:00Z'));
}
function fold(text) {
  return String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
}
function address(row) {
  const street = (row.street_name || '').replace(/^0+(?=\d)/,'');
  const suffix = row.street_suffix === 'Av' ? 'Ave' : row.street_suffix;
  return [row.street_number,row.street_number_suffix,street,suffix].filter(Boolean).join(' ') || 'Unspecified address';
}
function cityRecord(row) {
  return CITY_API + '?record_id=' + encodeURIComponent(row.record_id);
}
function classify(row) {
  const d = fold(row.description);
  function decision(lead,label,reason,evidence,rank=5) {
    const sentences = [];
    for (const part of (row.description || '').split(/(?<=[.!?])\s+/)) {
      const last=sentences.length-1;
      if(last>=0 && /(?:\bt\.i\.|\bno\.|\bste\.)$/i.test(sentences[last]))sentences[last]+=' '+part;
      else sentences.push(part);
    }
    const sentence = sentences.find(s => evidence && evidence.test(fold(s)));
    return {lead,label,reason,quote:(sentence || row.description || '').trim(),rank};
  }
  if (/cancel|withdraw|revok|expir|suspend|disapprov|denied|abandon/.test(fold(row.status)))
    return decision(false,'Inactive permit','The current city status removes this permit from active leads.');
  const changeAway = /(?:from (?:an? )?(?:existing )?(?:restaurant|cafe|coffee shop)\b.{0,65}?\bto\b.{0,14}(?:pet grooming|office|childcare|dwelling|residen|salon))|(?:convert.{0,33}(?:restaurant|cafe).{0,35}into (?:an? )?(?:office|residen|dwelling))/;
  if (changeAway.test(d) || (/animal sale or care/.test(fold(row.proposed_use)) && /restaurant|cafe/.test(d)))
    return decision(false,'Change away from food service','The permit describes the former use. The new occupant serves a different market.',changeAway,0);
  if (/\bcomplete[dt]?\b/.test(fold(row.status)))
    return decision(false,'Completed work','The city marks this work complete. It falls outside the active opening search.');
  if (/employee cafeteria|coffee station|office (?:pantry|breakroom)|coffee counter replacement|repair only|after fire damage|normal wear and tear|replacing oven|exhaust fan to reduce odor/.test(d))
    return decision(false,'Existing use or maintenance','The scope describes an internal amenity, repair, or equipment replacement.');
  if (/(?:new|proposed)\s+(?:(?:specialty|retail)\s+)?(?:cafe\b|coffee shop|coffeehouse)/.test(d))
    return decision(true,'New café','The permit explicitly describes a new café.',/(?:new|proposed)\s+(?:(?:specialty|retail)\s+)?(?:cafe\b|coffee shop|coffeehouse)/,0);
  if (/(?:\bto |\binto |\bto a |\binto a )(?:cafe\b|coffee shop|coffeehouse)|\bcafe in (?:an? )?vacant|coffee shop.{0,40}(?:warm|cold) shell/.test(d))
    return decision(true,'Café conversion','The work creates a coffee-serving space in a former use, vacant unit, or shell.',/to (?:a )?(?:cafe|coffee shop)|cafe in .*vacant|coffee shop.{0,40}shell/,1);
  if (/(?:coffee\s*&\s*bakery service|(?:new.{0,30}coffee counter.{0,18}vacant)|(?:empty|vacant).{0,230}food service equipment for coffee)/.test(d))
    return decision(true,'Coffee counter','The permit adds coffee service or a coffee counter to a retail or vacant space.',/coffee/,2);
  const opening = /(?:new|proposed)\s+(?:(?:gelato|espresso|bakery|specialty|retail|public|tea|and)\s+|&\s+){1,5}(?:cafe|coffee shop)\b|(?:prepare|build|convert|conversion|converting|change of use)[^.]{0,175}(?:\(n\)\s*(?:cafe|coffee shop)\b|\ba public (?:cafe|coffee shop)\b|\bto (?:a )?(?:tea (?:and )?)?coffee shop\b)/;
  if (opening.test(d))
    return decision(true,'Café opening','The work describes a new coffee-serving space.',opening,1);
  if (/\b(?:cafe\b|coffee|bakery)/.test(d))
    return decision(false,'Opening unconfirmed','Coffee or bakery work is mentioned, but the description does not establish a new public café.',/cafe\b|coffee|bakery/);
  return decision(false,'Restaurant only','The description does not establish a new café or coffee counter.',/restaurant/);
}
function groupRecords(rows) {
  const groups = new Map();
  for (const row of rows) {
    const finding = classify(row), name = address(row);
    const key = fold(name === 'Unspecified address' ? row.record_id : name);
    const id = (finding.lead ? 'lead:' : 'excluded:') + key;
    if (!groups.has(id)) groups.set(id,{id,key,name,lead:finding.lead,records:[]});
    groups.get(id).records.push({row,finding});
  }
  for (const g of groups.values()) {
    g.records.sort((a,b) => b.row.issued_date.localeCompare(a.row.issued_date) || a.finding.rank-b.finding.rank || String(b.row.record_id).localeCompare(String(a.row.record_id)));
    Object.assign(g,g.records[0]);
    g.coords = g.records.map(e=>e.row.location?.coordinates).find(p=>Array.isArray(p) && p.length===2 && p.every(Number.isFinite));
  }
  return [...groups.values()].sort((a,b)=>a.finding.rank-b.finding.rank || b.row.issued_date.localeCompare(a.row.issued_date) || a.name.localeCompare(b.name));
}
async function fetchRecent(asOf) {
  const first = shiftDate(asOf,-89), end = shiftDate(asOf,1);
  const clause = CANDIDATE_WORDS.map(w => "lower(description) like '%"+w+"%'").join(' or ');
  const query = new URLSearchParams({'$select':FIELDS,'$where':"issued_date >= '"+first+"T00:00:00' and issued_date < '"+end+"T00:00:00' and ("+clause+")",'$order':'issued_date desc,record_id','$limit':'1000'});
  const records = new Map();
  for (let offset=0;;offset+=1000) {
    query.set('$offset',String(offset));
    const res = await fetch(CITY_API+'?'+query,{signal:AbortSignal.timeout(22000),cache:'no-store'});
    if (!res.ok) throw Error('DataSF returned '+res.status);
    const page = await res.json();
    if (!Array.isArray(page) || page.some(r=>!r.record_id || !r.permit_number || !r.issued_date || typeof r.description!=='string')) throw Error('Unexpected DataSF response');
    for (const r of page) records.set(r.record_id,r);
    if (page.length<1000) return [...records.values()];
  }
}
