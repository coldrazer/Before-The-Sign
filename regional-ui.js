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
function draw(){
  const term=byId("q").value.trim().toLowerCase();
  const results=snapshot.records.filter(([src,c,...rest])=>(!byId("county").value||byId("county").value===c)&&(!byId("source").value||byId("source").value===src)&&[c,...rest].join(" ").toLowerCase().includes(term));
  const pages=Math.max(1,Math.ceil(results.length/pageSize));
  page=Math.max(0,Math.min(page,pages-1));
  byId("count").textContent=results.length.toLocaleString()+" source records";
  const body=byId("rows");body.replaceChildren();
  for(const [src,c,city,number,address,date,type,id] of results.slice(page*pageSize,(page+1)*pageSize)){
    const tr=body.insertRow(),cell=tr.insertCell();cell.textContent=address||"Address unreported";
    const small=document.createElement("small");small.textContent=[city,type].filter(Boolean).join(" · ");cell.append(small);
    tr.insertCell().textContent=c;tr.insertCell().textContent=date;
    const link=document.createElement("a");link.textContent=number||sourceNames[src]+" record";
    link.href=src==="sf"?"https://data.sf.gov/resource/i98e-djp9.json?record_id="+encodeURIComponent(id):"https://publish.data.ca.gov/api/3/action/datastore_search?resource_id=fe505d9b-8c36-42ba-ba30-08bc4f34e022&filters="+encodeURIComponent(JSON.stringify({_id:Number(id)}));
    tr.insertCell().append(link);
  }
  byId("position").textContent=results.length?"Page "+(page+1)+" of "+pages:"No matches";
  byId("prev").disabled=page===0;byId("next").disabled=page+1>=pages;
}
for(const id of ["county","source","q"])byId(id).addEventListener("input",()=>{page=0;draw()});
byId("prev").onclick=()=>{page--;draw()};byId("next").onclick=()=>{page++;draw()};draw();
