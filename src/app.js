const $ = id=>document.getElementById(id);
const esc = value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon = name=>'<svg class="icon" aria-hidden="true"><use href="#'+name+'"/></svg>';
const bundle=JSON.parse($('snapshot').textContent);
const PREFIX='before-sign:v1:';
let toastTimer, storageOK=true;
function read(key,fallback) {
  try {return JSON.parse(localStorage.getItem(PREFIX+key)) ?? fallback;}catch{return fallback;}
}
function write(key,value) {
  try {localStorage.setItem(PREFIX+key,JSON.stringify(value));return true;}
  catch {storageOK=false;return false;}
}
let cache=read('data',null);
if(!Array.isArray(cache?.rows) || !/^\d{4}-\d{2}-\d{2}$/.test(cache.asOf) || cache.asOf<bundle.asOf)cache=null;
let data=cache||bundle, saved=read('saved',{}), alertPref=read('alert',null);
let view='explorer', type='lead', selected='', visible=[], period=90, query='', refreshJob=null, retryAfter=0;
let demoPinned=false, alertPersistent=true;
function persistAlert(){alertPersistent=write('alert',alertPref);return alertPersistent;}
let cityGroups=groupRecords(data.rows);
const drawMap=setupMap(id=>selectGroup(id,true));
function toast(message) {
  $('toast').textContent=message;clearTimeout(toastTimer);toastTimer=setTimeout(()=>{$('toast').textContent='';},5500);
}
function bookmarked(g) {return Boolean(saved[g.key]);}
function bookmarkButton(g) {
  const on=bookmarked(g),label=(on?'Unsave ':'Save ')+g.name;
  return '<button class="iconBtn '+(on?'booked':'')+'" data-save="'+esc(g.id)+'" aria-label="'+esc(label)+'" title="'+esc(label)+'" aria-pressed="'+on+'">'+icon('bookmark')+'</button>';
}
function savedGroups() {
  return Object.entries(saved).map(([key,rows])=>{
    const old=groupRecords(rows)[0];
    return cityGroups.find(g=>g.key===key && g.lead) || cityGroups.find(g=>g.key===key) || old;
  }).filter(Boolean);
}
function selectGroup(id,fromMap=false) {
  if(!visible.some(g=>g.id===id))return;
  selected=id;render(false,true);
  if(fromMap){
    const active=$('list').querySelector('.selected');
    if(active)$('list').scrollTop+=active.getBoundingClientRect().top-$('list').getBoundingClientRect().top-$('list').clientHeight*.35;
  }
}
function render(fit=false,reveal=false) {
  const savedView=view==='saved',start=shiftDate(data.asOf,1-period);
  const periodRows=data.rows.filter(r=>r.issued_date.slice(0,10)>=start);
  const pool=savedView?savedGroups():groupRecords(periodRows);
  const term=fold(query).trim();
  const displayedPool=pool.map(g=>{
    const exact=term && g.records.find(e=>fold(e.row.permit_number)===term);
    if(!exact)return g;
    return {...g,...exact,records:[exact,...g.records.filter(e=>e!==exact)]};
  });
  const matches=displayedPool.filter(g=>!term || g.records.some(({row})=>fold([g.name,row.neighborhoods_analysis_boundaries,row.permit_number,row.description].join(' ')).includes(term)));
  visible=savedView?matches:matches.filter(g=>g.lead===(type==='lead'));
  if(!visible.some(g=>g.id===selected)){
    const demo=visible.find(g=> (type==='lead'?'4138 3rd St':'1192 Geneva Ave')===g.name);
    selected=(demo || visible[0])?.id || '';
  }
  const current=visible.find(g=>g.id===selected);
  $('explorer').setAttribute('aria-pressed',String(!savedView));$('saved').setAttribute('aria-pressed',String(savedView));
  $('savedCount').textContent=Object.keys(saved).length||'';
  $('title').textContent=savedView?'Saved café leads':'Café permit explorer';
  $('subtitle').textContent=savedView?'Your shortlist of addresses for wholesale outreach.':'Find future café customers in San Francisco’s building permits.';
  $('listTitle').textContent=savedView?'Your shortlist':'Permit leads';
  $('tabs').hidden=savedView;$('period').parentElement.hidden=savedView;
  $('leadsTab').setAttribute('aria-pressed',String(type==='lead'));$('excludedTab').setAttribute('aria-pressed',String(type==='excluded'));
  $('leadsTab').querySelector('span').textContent=matches.filter(g=>g.lead).length;
  $('excludedTab').querySelector('span').textContent=matches.filter(g=>!g.lead).length;
  $('listMeta').textContent=visible.length+' '+(visible.length===1?'address':'addresses')+(savedView?' saved':(' · '+shortDate(start)+' – '+shortDate(data.asOf,true)));
  $('list').innerHTML=visible.map(g=>'<div class="result '+(g.id===selected?'selected':'')+'"><button class="rowBtn" data-row="'+esc(g.id)+'" aria-pressed="'+(g.id===selected)+'"><strong>'+esc(g.name)+'</strong><small>'+esc(g.row.neighborhoods_analysis_boundaries||'San Francisco')+'</small><time>Issued '+shortDate(g.row.issued_date,true)+(g.records.length>1?' · '+g.records.length+' permits':'')+'</time></button>'+(g.lead||bookmarked(g)?bookmarkButton(g):'')+'</div>').join('') ||
    '<div class="empty"><strong>'+(savedView&&!Object.keys(saved).length?'Your shortlist is empty':'No matching addresses')+'</strong>'+(savedView&&!Object.keys(saved).length?'Bookmark a café lead to keep it here.':'Try another search or a wider period.')+'</div>';
  $('dataDate').textContent=(data===bundle?'Demo snapshot':'City data checked')+' · '+shortDate(data.asOf,true);
  $('replay').hidden=data===bundle;
  const isExcluded=!savedView && type==='excluded';
  $('legendType').textContent=isExcluded?'Excluded permit':'Café lead';
  document.querySelector('.legend').classList.toggle('excluded',isExcluded);
  drawMap(visible,selected,fit,reveal);
  renderDetail(current);renderAlertNotice();
}
function renderDetail(g) {
  if(!g){$('detail').innerHTML='<div class="empty"><strong>No permit selected</strong>Select an address to see its city record.</div>';return;}
  const {row,finding}=g;
  const related=g.records.slice(1).map(({row:r})=>'<li><a href="'+esc(cityRecord(r))+'" target="_blank" rel="noopener">'+esc(r.permit_number)+'</a> · '+shortDate(r.issued_date,true)+'</li>').join('');
  $('detail').innerHTML='<div class="detailHeading"><p class="eyeline">Selected permit</p><h2>'+esc(g.name)+'</h2><p class="meta">'+esc(row.neighborhoods_analysis_boundaries||'San Francisco')+' · Issued '+shortDate(row.issued_date,true)+(g.coords?'':' · Location unavailable')+'</p><div class="detailActions"><a class="button primary" href="'+esc(cityRecord(row))+'" target="_blank" rel="noopener">'+icon('external')+'View city record</a>'+(g.lead||bookmarked(g)?bookmarkButton(g):'')+'</div></div>'+
    '<div class="evidence"><p class="eyeline">'+(g.lead?'Opening type':'Reason excluded')+'</p><h3>'+esc(finding.label)+'</h3><blockquote>“'+esc(finding.quote)+'”</blockquote><details><summary>Permit evidence and details</summary><p>'+esc(finding.reason)+'</p><p><b>Permit '+esc(row.permit_number)+'</b> · City status: '+esc(row.status||'unreported')+'</p><p>'+esc(row.description)+'</p>'+(related?'<p><b>Other matching permits at this address</b></p><ul>'+related+'</ul>':'')+'</details></div>';
}
function saveGroup(id) {
  const g=visible.find(x=>x.id===id);if(!g)return;
  if(storageOK)saved=read('saved',saved);
  const was=bookmarked(g);
  if(was)delete saved[g.key];else saved[g.key]=g.records.map(e=>e.row);
  write('saved',saved);render();
  toast(storageOK?(was?'Removed from saved leads.':g.name+' saved.'):'Saved for this session. Browser storage is unavailable.');
}
function changeView(next) {
  view=next;query='';$('query').value='';selected='';render(true);$('list').scrollTop=0;
}
$('explorer').onclick=()=>changeView('explorer');$('saved').onclick=()=>changeView('saved');
$('home').onclick=e=>{e.preventDefault();type='lead';changeView('explorer');};
for(const [element,value] of [['leadsTab','lead'],['excludedTab','excluded']]) $(element).onclick=()=>{type=value;selected='';query='';$('query').value='';render(true);const row=$('list').querySelector('.selected');$('list').scrollTop=row?row.offsetTop-$('list').offsetTop:0;};
$('query').oninput=e=>{query=e.target.value;render(true);$('list').scrollTop=0;};
$('period').onchange=e=>{period=Number(e.target.value);render(true);};
for(const host of [$('list'),$('detail')]) host.addEventListener('click',e=>{
  const save=e.target.closest('[data-save]'),row=e.target.closest('[data-row]');
  if(save){const id=save.dataset.save;saveGroup(id);[...host.querySelectorAll('[data-save]')].find(el=>el.dataset.save===id)?.focus({preventScroll:true});}
  else if(row){selectGroup(row.dataset.row);$('list').querySelector('.selected .rowBtn')?.focus({preventScroll:true});if(matchMedia('(max-width:690px)').matches)$('detail').scrollIntoView({block:'center'});}
});
function currentKeys(){return cityGroups.filter(g=>g.lead).map(g=>g.key);}
function recordAlertCheck() {
  if(!alertPref)return;
  const keys=currentKeys(),known=new Set(alertPref.known || []);
  const fresh=cityGroups.filter(g=>g.lead && !known.has(g.key) && (!alertPref.firstScheduled || g.row.issued_date.slice(0,10)>=shiftDate(sfToday(),-6))).map(g=>g.key);
  alertPref={known:keys,lastChecked:sfToday(),due:shiftDate(sfToday(),7),unread:[...new Set([...(alertPref.unread||[]),...fresh])].filter(k=>keys.includes(k))};
  persistAlert();return fresh.length;
}
async function refresh({alertCheck=false}={}) {
  if(refreshJob){const ok=await refreshJob;if(ok && alertCheck && alertPref && alertPref.lastChecked!==sfToday()){recordAlertCheck();renderAlertNotice();}return ok;}
  $('refreshBtn').disabled=true;$('refreshBtn').innerHTML=icon('refresh')+'Checking…';
  refreshJob=(async()=>{
    try {
      const asOf=sfToday(),rows=await fetchRecent(asOf);
      data={rows,asOf};demoPinned=false;cityGroups=groupRecords(rows);write('data',data);
      const n=alertPref && (alertCheck||alertPref.due<=asOf)?recordAlertCheck():null;
      render(true);toast(n==null?'City data refreshed.':n+' new café '+(n===1?'address':'addresses')+' since your last alert check.');return true;
    } catch {
      retryAfter=Date.now()+30*60*1000;
      toast('DataSF is unavailable. Showing the '+shortDate(data.asOf,true)+' copy.');return false;
    } finally {
      $('refreshBtn').disabled=false;$('refreshBtn').innerHTML=icon('refresh')+'Refresh data';refreshJob=null;
      if($('dialog').open)renderAlertDialog();
    }
  })();return refreshJob;
}
$('refreshBtn').onclick=()=>refresh();
function replay(){
  data=bundle;demoPinned=true;cityGroups=groupRecords(data.rows);type='lead';period=90;$('period').value='90';changeView('explorer');
}
$('replay').onclick=replay;
function renderAlertNotice() {
  $('alertBtn').querySelector('.activeDot').hidden=!alertPref;
  const unread=alertPref?.unread||[],notice=$('alertNotice');notice.hidden=!unread.length || demoPinned;
  if(unread.length){
    const groups=cityGroups.filter(g=>g.lead && unread.includes(g.key));
    notice.innerHTML='<strong>Weekly alert</strong> · '+groups.length+' new café '+(groups.length===1?'address':'addresses')+' · '+groups.map(g=>'<button data-alert-key="'+esc(g.key)+'">'+esc(g.name)+'</button>').join(' ')+' <button id="dismissAlert">Dismiss</button>';
    notice.querySelectorAll('[data-alert-key]').forEach(b=>b.onclick=()=>{view='explorer';type='lead';period=90;$('period').value='90';query='';$('query').value='';selected='lead:'+b.dataset.alertKey;render(true);});
    $('dismissAlert').onclick=()=>{alertPref.unread=[];persistAlert();renderAlertNotice();};
  }
}
function renderAlertDialog() {
  const on=!!alertPref;
  $('alertBody').innerHTML='<p>Track newly matched café addresses across San Francisco. The explorer checks DataSF every seven days while open and catches up on your next visit.</p>'+
    (on?'<p><b>'+(alertPersistent?'Alert saved on this device.':'Session-only alert. Browser storage is unavailable.')+'</b><br>Next check '+shortDate(alertPref.due,true)+'.</p><div class="actions"><button class="button primary" id="checkAlert">Check now</button><button class="button outline" id="calBtn">Calendar reminder</button></div><p class="secondary">On Windows, open <b>Weekly alerts.cmd</b> beside this app to schedule a Monday check with the browser closed.</p><button class="linkBtn" id="stopAlert">Turn off in-app alert</button>':'<div class="actions"><button class="button primary" id="enableAlert">'+icon('bell')+'Save weekly alert</button></div>')+
    '<p class="secondary">Matches use permit descriptions and city status. An issued permit signals planned work. Opening dates require follow-up.</p>';
  if(on){
    if(!alertPersistent){const retry=document.createElement('button');retry.className='button outline';retry.textContent='Retry saving';retry.onclick=()=>{persistAlert();renderAlertDialog();};$('alertBody').querySelector('.actions').append(retry);}
    $('checkAlert').disabled=!!refreshJob;$('checkAlert').onclick=()=>{$('checkAlert').disabled=true;refresh({alertCheck:true});};
    $('calBtn').onclick=calendarReminder;
    $('stopAlert').onclick=()=>{alertPref=null;write('alert',null);renderAlertDialog();renderAlertNotice();toast('In-app alert turned off.');};
  }else $('enableAlert').onclick=()=>{
    alertPref={known:currentKeys(),lastChecked:data.asOf,due:shiftDate(sfToday(),7),unread:[]};
    persistAlert();renderAlertDialog();renderAlertNotice();
    toast(alertPersistent?'Weekly café alert saved.':'Browser storage is unavailable. This alert lasts for this session.');
  };
}
function calendarReminder() {
  const day=alertPref.due.replaceAll('-',''),stamp=new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Before the Sign Goes Up//Cafe alerts//EN','BEGIN:VEVENT','UID:cafe-permit-review-'+day+'@beforethesign.local','DTSTAMP:'+stamp,'DTSTART:'+day+'T090000','DURATION:PT10M','RRULE:FREQ=WEEKLY','SUMMARY:Review San Francisco café leads','DESCRIPTION:Open Before the Sign Goes Up and check your weekly café alert.','BEGIN:VALARM','TRIGGER:PT0M','ACTION:DISPLAY','DESCRIPTION:Review café permits','END:VALARM','END:VEVENT','END:VCALENDAR'];
  const url=URL.createObjectURL(new Blob([lines.join('\r\n')+'\r\n'],{type:'text/calendar;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='Weekly café permit review.ics';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
$('alertBtn').onclick=()=>{renderAlertDialog();$('dialog').showModal();};
$('closeDialog').onclick=()=>$('dialog').close();
$('dialog').addEventListener('click',e=>{if(e.target!==$('dialog'))return;const r=$('dialog').getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)$('dialog').close();});
function checkDue(){if(!demoPinned && alertPref && alertPref.due<=sfToday() && !document.hidden && !refreshJob && Date.now()>=retryAfter) refresh({alertCheck:true});}
function scheduledOpen(){
  if(!location.hash.startsWith('#weekly-check'))return;
  if(!alertPref){
    alertPref={known:[],firstScheduled:true,due:sfToday(),unread:[]};
    persistAlert();
  }
  refresh({alertCheck:true});
}
if(location.hash==='#demo')replay();else render(true);
scheduledOpen();checkDue();
window.addEventListener('hashchange',scheduledOpen);
window.addEventListener('storage',e=>{
  if(e.key===PREFIX+'saved'){saved=read('saved',{});render();}
  if(e.key===PREFIX+'alert'){alertPref=read('alert',null);renderAlertNotice();if($('dialog').open)renderAlertDialog();}
});
window.addEventListener('focus',checkDue);document.addEventListener('visibilitychange',checkDue);setInterval(checkDue,60000);
