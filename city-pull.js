const cityApi = document.body.dataset.cityApi;
const city = "San Francisco";

async function fetchJson(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error("Request failed (" + response.status + ")");
  return response.json();
}

function sfDateWindow() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(new Date());
  const part = type => Number(parts.find(item => item.type === type).value);
  const midnight = Date.UTC(part("year"), part("month") - 1, part("day"));
  const day = offset => new Date(midnight + offset * 86400000).toISOString().slice(0, 10);
  return {start: day(-89), end: day(0), stop: day(1)};
}

async function pullFromDataSF() {
  const {start, end, stop} = sfDateWindow();
  const rules = await fetchJson("business-rules.json");
  const remove = rules.remove.map(pattern => new RegExp(pattern, "g"));
  const patterns = Object.entries(rules.patterns).map(([key, pattern]) => [key, new RegExp(pattern)]);
  const records = new Map(), businessTags = {};
  const params = new URLSearchParams({
    $where: "issued_date >= '" + start + "' AND issued_date < '" + stop + "'",
    $order: "issued_date DESC,record_id", $limit: "1000",
    $select: "record_id,permit_number,street_number,street_number_suffix,street_name,street_suffix,issued_date,permit_type_definition,description"
  });
  for (let offset = 0; ; offset += 1000) {
    params.set("$offset", offset);
    const batch = await fetchJson("https://data.sf.gov/resource/i98e-djp9.json?" + params);
    for (const item of batch) {
      const address = [item.street_number, item.street_number_suffix, item.street_name, item.street_suffix].filter(Boolean).join(" ");
      records.set(item.record_id, ["sf", city, city, item.permit_number, address, item.issued_date.slice(0, 10), item.permit_type_definition, item.record_id]);
      let description = normalize(item.description || "");
      for (const pattern of remove) description = description.replace(pattern, " ");
      const tags = patterns.filter(([, pattern]) => pattern.test(description)).map(([key]) => key);
      if ((tags.includes("tech") || tags.includes("grocery")) && !tags.includes("retail")) tags.unshift("retail");
      if (tags.length) businessTags["sf:" + item.record_id] = tags;
    }
    if (batch.length < 1000) break;
    byId("pull-status").textContent = "Received " + records.size.toLocaleString() + " city records…";
  }
  return {start, end, records: [...records.values()], businessTags};
}

let cityView = false;
let queryVersion = 0;
let queryTimer;

function searchSavedIndex() {
  const version = ++queryVersion;
  clearTimeout(queryTimer);
  indexedMatches = null;
  const query = byId("q").value.trim();
  draw();
  if (!cityApi || !cityView || !query || aliases.has(normalize(query))) return;
  queryTimer = setTimeout(async () => {
    try {
      const data = await fetchJson(cityApi + "?q=" + encodeURIComponent(query));
      if (version !== queryVersion) return;
      indexedMatches = new Set(data.records.map(row => row[7]));
      draw();
    } catch {
      if (version === queryVersion) byId("pull-status").textContent = "Full-text search is unavailable. Showing matches from loaded permit fields.";
    }
  }, 180);
}

byId("q").addEventListener("input", searchSavedIndex);
function showIndex(data) {
  cityView = Boolean(data);
  activeRecords = data ? data.records : snapshot.records;
  activeTags = data ? data.businessTags : snapshot.businessTags;
  searchIndex = indexRecords(activeRecords);
  for (const id of ["county", "source"]) {
    byId(id).value = data ? (id === "county" ? city : "sf") : "";
    byId(id).disabled = Boolean(data);
  }
  page = 0;
  searchSavedIndex();
  byId("regional").hidden = !data;
  byId("pull-status").textContent = data
    ? activeRecords.length.toLocaleString() + " San Francisco building permit records issued from " + data.start + " through " + data.end + "."
    : "";
}

byId("pull").onclick = async () => {
  byId("pull").disabled = true;
  byId("regional").disabled = true;
  byId("pull-status").textContent = "Pulling San Francisco building permits from DataSF…";
  try {
    const data = cityApi ? await fetchJson(cityApi + "/pull", {
      method: "POST", headers: {"X-Permit-Pull": "1"}
    }) : await pullFromDataSF();
    showIndex(data);
  } catch (error) {
    byId("pull-status").textContent = "Pull failed. Your current results are still available. " + error.message;
  } finally {
    byId("pull").disabled = false;
    byId("regional").disabled = false;
  }
};
byId("regional").onclick = () => showIndex(null);

if (cityApi) {
  byId("pull").disabled = true;
  fetchJson(cityApi).then(data => { if (data) showIndex(data); })
    .catch(() => { byId("pull-status").textContent = "Could not load the saved city index."; })
    .finally(() => { byId("pull").disabled = false; });
}
