function project([lng,lat]) {return [(lng+122.53)*6100,(37.822-lat)*7718];}
function setupMap(onPick) {
  const svg=document.getElementById('map'), pins=document.getElementById('pins'), ns='http://www.w3.org/2000/svg';
  let groups=[], selected='', zoom=1, center=[530,455], home=[530,455], baseHeight=720, drag=null, movedAt=0;
  function size() {
    const ratio=svg.clientWidth/Math.max(1,svg.clientHeight);
    const h=baseHeight/zoom, w=h*ratio;
    return {w,h,ratio};
  }
  function node(type,attrs) {
    const el=document.createElementNS(ns,type);
    for (const [k,v] of Object.entries(attrs)) el.setAttribute(k,v);
    return el;
  }
  function draw() {
    const {w,h}=size();
    if (!w) return;
    svg.setAttribute('viewBox',[center[0]-w/2,center[1]-h/2,w,h].join(' '));
    const scale=h/svg.clientHeight,small=svg.clientWidth<550;
    svg.style.setProperty('--map-type',scale*(small?8.2:10.8)+'px');
    svg.style.setProperty('--water-type',scale*(small?11:15)+'px');
    svg.style.setProperty('--park-type',scale*(small?9.3:13)+'px');
    const occupied=[];
    for(const label of svg.querySelectorAll('.mapLabel')){
      const x=Number(label.getAttribute('x'))/scale,y=Number(label.getAttribute('y'))/scale;
      const half=label.textContent.length*(small?2.65:3.55);
      const box=[x-half,y-10,x+half,y+3];
      const overlaps=occupied.some(b=>box[0]<b[2]+3 && box[2]>b[0]-3 && box[1]<b[3]+2 && box[3]>b[1]-2);
      label.style.visibility=overlaps?'hidden':'visible';
      if(!overlaps)occupied.push(box);
    }
    const ordered=[...groups.filter(g=>g.id!==selected),...groups.filter(g=>g.id===selected)];
    const focusedPin=pins.contains(document.activeElement)?document.activeElement.dataset.id:null;
    pins.replaceChildren(...ordered.filter(g=>g.coords).map(g=>{
      const [x,y]=project(g.coords),active=g.id===selected;
      const el=node('g',{class:'marker',transform:'translate('+x+' '+y+') scale('+scale+')',role:'button',tabindex:'0','data-id':g.id,'aria-label':'Show '+g.name,'aria-pressed':String(active)});
      const title=node('title',{});title.textContent=g.name;el.append(title,node('circle',{r:15,class:'target'}));
      if (active) {
        el.append(node('path',{class:'dot',d:'M0 0C-2 -4 -11 -11 -11 -18a11 11 0 0 1 22 0C11 -11 2 -4 0 0Z',fill:'#c4542f',stroke:'white','stroke-width':2.4}),node('circle',{cx:0,cy:-18,r:3.8,fill:'white'}));
      } else el.append(node('circle',{r:7.4,class:'dot',fill:g.lead?'#175b42':'#716458',stroke:'white','stroke-width':2.5}));
      return el;
    }));
    if(focusedPin) [...pins.children].find(p=>p.dataset.id===focusedPin)?.focus({preventScroll:true});
    document.getElementById('zoomOut').disabled=zoom<=0.7;
    document.getElementById('zoomIn').disabled=zoom>=6;
  }
  function reset() {
    const pts=groups.filter(g=>g.coords).map(g=>project(g.coords)),ratio=svg.clientWidth/Math.max(svg.clientHeight,1);
    const xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]);
    const left=Math.min(150,...xs),right=Math.max(910,...xs),top=Math.min(112,...ys),bottom=Math.max(692,...ys);
    home=[(left+right)/2,(top+bottom)/2];
    baseHeight=Math.max(bottom-top+108,(right-left+130)/Math.max(ratio,.3));
    zoom=1;center=[...home];draw();
  }
  function zoomBy(k, anchor) {
    const old=zoom;
    zoom=Math.max(.7,Math.min(6,zoom*k));
    if(anchor) center=center.map((c,i)=>anchor[i]+(c-anchor[i])*old/zoom);
    draw();
  }
  function point(e) {
    const rect=svg.getBoundingClientRect(),{w,h}=size();
    return [center[0]+((e.clientX-rect.left)/rect.width-.5)*w,center[1]+((e.clientY-rect.top)/rect.height-.5)*h];
  }
  document.getElementById('zoomIn').onclick=()=>zoomBy(1.5);
  document.getElementById('zoomOut').onclick=()=>zoomBy(1/1.5);
  document.getElementById('resetMap').onclick=reset;
  svg.addEventListener('wheel',e=>{if(!e.ctrlKey&&!e.metaKey)return;e.preventDefault();zoomBy(e.deltaY<0?1.15:1/1.15,point(e));},{passive:false});
  svg.addEventListener('pointerdown',e=>{
    if(e.button!==0||e.target.closest('.marker'))return;
    drag={x:e.clientX,y:e.clientY,origin:[...center],id:e.pointerId};svg.setPointerCapture(e.pointerId);svg.classList.add('dragging');
  });
  svg.addEventListener('pointermove',e=>{
    if(drag?.id!==e.pointerId)return;
    const scale=size().h/svg.clientHeight,dx=e.clientX-drag.x,dy=e.clientY-drag.y;
    if(Math.abs(dx)+Math.abs(dy)>4)movedAt=performance.now();
    center=[drag.origin[0]-dx*scale,drag.origin[1]-dy*scale];draw();
  });
  function endDrag(){drag=null;svg.classList.remove('dragging');}
  svg.addEventListener('pointerup',endDrag);svg.addEventListener('pointercancel',endDrag);
  svg.addEventListener('click',e=>{const pin=e.target.closest('.marker');if(pin && performance.now()-movedAt>100)onPick(pin.dataset.id);});
  svg.addEventListener('keydown',e=>{
    const pin=e.target.closest('.marker');
    if(pin && ['Enter',' '].includes(e.key)){e.preventDefault();onPick(pin.dataset.id);pins.querySelector('[aria-pressed="true"]')?.focus();return;}
    if(['+','=','-'].includes(e.key)){e.preventDefault();zoomBy(e.key==='-'?1/1.5:1.5);return;}
    const dir={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
    if(dir){e.preventDefault();center=center.map((c,i)=>c+dir[i]*size().h*.12);draw();}
  });
  new ResizeObserver(reset).observe(svg);
  return function display(next, id, fit=false, reveal=false) {
    groups=next;selected=id;
    if(fit){reset();return;}
    const active=groups.find(g=>g.id===id && g.coords);
    if(reveal && active){
      const p=project(active.coords),{w,h}=size();
      if(Math.abs(p[0]-center[0])>w*.45||Math.abs(p[1]-center[1])>h*.42)center=p;
    }
    draw();
  };
}
