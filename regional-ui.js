const byId=id=>document.getElementById(id);
const sourceNames={housing:"California HCD",sf:"DataSF"};
const pageSize=20;
let page=0;
const counties=[...new Set(snapshot.coverage.map(r=>r[1]))].sort();
for(const c of counties)byId("county").add(new Option(c,c));
for(const [src,c,from,to,status,n] of snapshot.coverage){
  const item=document.createElement("li");
  item.textContent=c+" · "+sourceNames[src]+" · "+from+" to "+to+" · "+status+" · "+n+" rows received";
  byId("coverage").append(item);
}
const types=snapshot.businessTypes;
const normalize=text=>text.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
const aliases=new Map();
for(const [key,[label,terms]] of Object.entries(types)){
  byId("business").add(new Option(label,key));
  for(const name of [label,...terms]) aliases.set(normalize(name),key);
}
byId("business").add(new Option("Unclassified","unclassified"));
let activeRecords = snapshot.records;
let activeTags = snapshot.businessTags;
const tagsFor=(src,id)=>activeTags[src+":"+id]||[];
const words = text => normalize(text).match(/[\p{L}\p{N}]+/gu) || [];
function indexRecords(records) {
  return new Map(records.map(row => {
  const [source] = row;
  const tags = tagsFor(source, row[7]);
  const typeWords = tags.flatMap(key => [types[key][0], ...types[key][1]]);
  const fields = [...row, sourceNames[source], ...typeWords];
  return [row, [...new Set(words(fields.join(" ")))]];
}));
}
let searchIndex = indexRecords(activeRecords);
let indexedMatches = null;
function draw(){
  const term=normalize(byId("q").value), business=byId("business").value;
  const queryWords = words(term);
  const pool=activeRecords.filter(row=>{
    const [src,county]=row;
    if(byId("county").value && byId("county").value!==county)return false;
    if(byId("source").value && byId("source").value!==src)return false;
    return true;
  });
  const counts=new Map();
  for(const row of pool){
    const tags=tagsFor(row[0],row[7]);
    for(const key of tags.length?tags:["unclassified"])counts.set(key,(counts.get(key)||0)+1);
  }
  for(const option of byId("business").options){
    if(option.value)option.textContent=(types[option.value]?.[0]||"Unclassified")+" ("+(counts.get(option.value)||0).toLocaleString()+")";
  }
  const results=pool.filter(row=>{
    const tags=tagsFor(row[0],row[7]);
    if(business==="unclassified" ? tags.length>0 : business && !tags.includes(business))return false;
    if(aliases.has(term))return tags.includes(aliases.get(term));
    if(indexedMatches !== null)return indexedMatches.has(row[7]);
    const recordWords = searchIndex.get(row);
    return queryWords.every(word => recordWords.some(candidate => candidate.startsWith(word)));
  });
  const pages=Math.max(1,Math.ceil(results.length/pageSize));
  page=Math.max(0,Math.min(page,pages-1));
  byId("count").textContent=results.length.toLocaleString()+" source records";
  const body=byId("rows");body.replaceChildren();
  for(const [src,c,city,number,address,date,type,id] of results.slice(page*pageSize,(page+1)*pageSize)){
    const tr=body.insertRow(),cell=tr.insertCell();cell.textContent=address||"Address unreported";
    const small=document.createElement("small");small.textContent=[city,type].filter(Boolean).join(" · ");cell.append(small);
    const tags=tagsFor(src,id);
    if(tags.length){
      const tag=document.createElement("small");
      tag.className="business-label";tag.textContent=tags.map(key=>types[key][0]).join(" · ");cell.append(tag);
    }
    tr.insertCell().textContent=c;tr.insertCell().textContent=date;
    const link=document.createElement("a");link.textContent=number||sourceNames[src]+" record";
    link.href=src==="sf"?"https://data.sf.gov/resource/i98e-djp9.json?record_id="+encodeURIComponent(id):"https://publish.data.ca.gov/api/3/action/datastore_search?resource_id=fe505d9b-8c36-42ba-ba30-08bc4f34e022&filters="+encodeURIComponent(JSON.stringify({_id:Number(id)}));
    tr.insertCell().append(link);
  }
  byId("position").textContent=results.length?"Page "+(page+1)+" of "+pages:"No matches · Try another type or a wider search";
  byId("prev").disabled=page===0;byId("next").disabled=page+1>=pages;
}
for(const id of ["county","source","business","q"])byId(id).addEventListener("input",()=>{page=0;draw()});
byId("prev").onclick=()=>{page--;draw()};byId("next").onclick=()=>{page++;draw()};draw();
