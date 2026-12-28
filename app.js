{
const $=i=>document.getElementById(i);
const photos=new Map();      // id -> {id,name,file,thumb,seq,el}
let picked=[],n=10,seq=0,adding=0;
const KEY='photo-picker';
// An album link looks like index.html#<token>. Without one, the page works on its own with local photos.
const token=/^#[0-9a-f]{32}$/.test(location.hash)?location.hash.slice(1):'';
let album=null;              // {response} once a shared album is open

/* ---------- Storage: kept in this browser only, so a reload keeps your place ---------- */
const dbP=new Promise((ok,no)=>{const r=indexedDB.open(KEY,1);r.onupgradeneeded=()=>r.result.createObjectStore('photos',{keyPath:'id'});r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)}).catch(()=>null);
const store=async(mode,fn)=>{const db=await dbP;if(!db)throw Error('no db');return new Promise((ok,no)=>{const t=db.transaction('photos',mode),r=fn(t.objectStore('photos'));t.oncomplete=()=>ok(r.result);t.onerror=t.onabort=()=>no(t.error)})};
const remember=()=>{try{localStorage.setItem(token?KEY+':'+token:KEY,JSON.stringify(token?{picked,response:album.response,name:$('who').value}:{n,picked}))}catch{}};

let msgT;
const say=t=>{$('msg').textContent=t;$('msg').hidden=false;clearTimeout(msgT);msgT=setTimeout(()=>$('msg').hidden=true,3200)};

/* ---------- Rendering ---------- */
function status(){
  const c=picked.length,rest=photos.size-c;
  $('count').textContent=`${c} / ${n}`;
  $('left').textContent=c>n?`${c-n} too many`:c===n?'All picked':`${n-c} to go`;
  $('rest').textContent=adding?`Loading, ${adding} left`:`${rest} ${rest===1?'photo':'photos'}`;
  if(token){$('sendBtn').disabled=c!==n||!n;$('clear').disabled=!c}
  $('empty').hidden=!!token||photos.size>0||adding>0;
  $('grid').hidden=$('fromBar').hidden=token?!photos.size:!$('empty').hidden;
  $('clear').disabled=!c;
  $('pool').querySelectorAll('.slot').forEach(e=>e.remove());
  for(let i=c;i<Math.min(n,c+60);i++){const s=document.createElement('div');s.className='slot';$('pool').append(s)}
}
function place(p){
  if(picked.includes(p.id)){$('pool').insertBefore(p.el,$('pool').querySelector('.slot'));return}
  let after=null;
  for(const e of $('grid').children)if(photos.get(e.dataset.id).seq>p.seq){after=e;break}
  $('grid').insertBefore(p.el,after);
}
function move(id,want=!picked.includes(id)){
  if(want===picked.includes(id))return true;
  if(want&&picked.length>=n){say(`You already have ${n}. Remove one${token?' first':' or raise the number'}.`);return false}
  picked=want?[...picked,id]:picked.filter(x=>x!==id);
  place(photos.get(id));status();remember();label(photos.get(id));
  if(want)photos.get(id).el.scrollIntoView({block:'nearest',inline:'nearest'});
  return true;
}
function label(p){p.el.firstChild.setAttribute('aria-label',`${p.name}, ${picked.includes(p.id)?'Remove':'Select'}`)}
function show(p){
  const el=p.el=document.createElement('figure');el.className='tile';el.dataset.id=p.id;
  el.innerHTML='<button class="pick"><img alt="" draggable="false"></button><button class="zoom" aria-label="View larger"><svg viewBox="0 0 18 18"><circle cx="7.5" cy="7.5" r="5"/><path d="m11.5 11.5 5 5"/></svg></button>';
  p.src=el.querySelector('img').src=p.src||URL.createObjectURL(p.thumb);
  photos.set(p.id,p);label(p);place(p);
}

/* ---------- Adding photos ---------- */
async function thumb(file){
  const url=URL.createObjectURL(file),im=new Image();
  try{im.src=url;await im.decode();
    const k=Math.min(1,400/Math.min(im.naturalWidth,im.naturalHeight)),c=document.createElement('canvas');
    c.width=Math.max(1,im.naturalWidth*k);c.height=Math.max(1,im.naturalHeight*k);
    c.getContext('2d').drawImage(im,0,0,c.width,c.height);
    return await new Promise((ok,no)=>c.toBlob(b=>b?ok(b):no(Error('thumb')),'image/webp',.85));
  }finally{URL.revokeObjectURL(url)}
}
const loading=new Set();
async function add(files){
  let bad=0,dup=0,unsaved=false;
  const jobs=[];
  for(const f of files){
    const id=[f.name,f.size,f.lastModified].join('|');
    if(photos.has(id)||loading.has(id)){dup++;continue}
    loading.add(id);jobs.push({id,name:f.name,file:f,seq:seq++});
  }
  adding+=jobs.length;status();
  await Promise.all([0,1,2].map(async()=>{
    for(let p;p=jobs.shift();){
      try{p.thumb=await thumb(p.file);show(p);
        const {id,name,file,thumb:t,seq:s}=p;
        await store('readwrite',o=>o.put({id,name,file,thumb:t,seq:s})).catch(()=>unsaved=true);
      }catch{bad++}
      loading.delete(p.id);adding--;status();
    }}));
  const m=[];
  if(bad)m.push(`Skipped ${bad} this browser can't open.`);
  if(dup)m.push(`Skipped ${dup} already added.`);
  if(unsaved)m.push('Storage is full, so some photos will be gone after a reload.');
  if(m.length)say(m.join(' '));
}
$('add').onclick=$('add2').onclick=()=>$('file').click();
$('file').onchange=e=>{add([...e.target.files]);e.target.value=''};
const hasFiles=e=>!token&&[...e.dataTransfer?.types||[]].includes('Files');
addEventListener('dragover',e=>{if(hasFiles(e)){e.preventDefault();$('from').classList.add('over')}});
addEventListener('dragleave',e=>{if(!e.relatedTarget)$('from').classList.remove('over')});
addEventListener('drop',e=>{if(hasFiles(e)){e.preventDefault();$('from').classList.remove('over');droppedImages(e.dataTransfer).then(f=>f.length?add(f):say('No photos found there.'),()=>say('Could not read that folder. Try again.'))}});

/* ---------- How many ---------- */
function setN(v){n=Math.min(999,Math.max(1,Math.round(v)||1));$('num').value=n;status();remember()}
$('minus').onclick=()=>setN(n-1);$('plus').onclick=()=>setN(n+1);
$('num').oninput=e=>{const v=+e.target.value;if(v>=1&&v<=999){n=Math.round(v);status();remember()}};
$('num').onchange=e=>setN(+e.target.value||n);

/* ---------- Click and drag (mouse: at once, touch: long press) ---------- */
let d=null,justDragged=false;
const zone=(x,y)=>document.elementFromPoint(x,y)?.closest('#from,#to');
function lift(){
  d.on=true;d.el.classList.add('lift');
  d.ghost=document.createElement('img');d.ghost.id='ghost';d.ghost.src=photos.get(d.id).src;document.body.append(d.ghost);follow();
}
function follow(){
  d.ghost.style.transform=`translate(${d.x-55}px,${d.y-55}px) rotate(3deg)`;
  const z=zone(d.x,d.y);for(const i of['from','to'])$(i).classList.toggle('over',z===$(i)&&z!==d.home);
}
function drop(ok){
  if(!d)return;clearTimeout(d.t);
  if(d.on){
    const z=zone(d.x,d.y);d.ghost.remove();d.el.classList.remove('lift');$('from').classList.remove('over');$('to').classList.remove('over');
    if(ok&&z&&z!==d.home)move(d.id,z===$('to'));
    justDragged=true;setTimeout(()=>justDragged=false,50);
  }
  d=null;
}
document.addEventListener('pointerdown',e=>{
  const el=e.target.closest('.tile');if(!el||e.button||d)return;
  d={el,id:el.dataset.id,home:el.closest('#from,#to'),x:e.clientX,y:e.clientY,x0:e.clientX,y0:e.clientY,pid:e.pointerId,touch:e.pointerType==='touch'};
  if(d.touch)d.t=setTimeout(lift,280);
});
document.addEventListener('pointermove',e=>{
  if(!d||e.pointerId!==d.pid)return;d.x=e.clientX;d.y=e.clientY;
  if(d.on)follow();
  else if(Math.hypot(d.x-d.x0,d.y-d.y0)>7){if(d.touch){clearTimeout(d.t);d=null}else lift()}
});
document.addEventListener('pointerup',e=>{if(d&&e.pointerId===d.pid)drop(true)});
document.addEventListener('pointercancel',e=>{if(d&&e.pointerId===d.pid)drop(false)});
document.addEventListener('touchmove',e=>{if(d?.on)e.preventDefault()},{passive:false});
document.addEventListener('contextmenu',e=>{if(d?.touch)e.preventDefault()});
document.addEventListener('click',e=>{
  const el=e.target.closest('.tile');if(!el||justDragged)return;
  if(e.target.closest('.zoom'))return open(el.dataset.id);
  const next=el.nextElementSibling;
  if(move(el.dataset.id)&&!e.detail)next?.querySelector('.pick')?.focus();
});

/* ---------- Larger view ---------- */
let cur,url;
function open(id){
  cur=id;const p=photos.get(id);URL.revokeObjectURL(url);$('big').src=url=p.full||URL.createObjectURL(p.file);$('big').alt=p.name;
  $('toggle').textContent=picked.includes(id)?'Remove':'Select';
  if(!$('view').open)$('view').showModal();
}
const step=k=>{const a=[...photos.values()].sort((x,y)=>x.seq-y.seq).map(p=>p.id);open(a[(a.indexOf(cur)+k+a.length)%a.length])};
$('prev').onclick=()=>step(-1);$('next').onclick=()=>step(1);$('close').onclick=()=>$('view').close();
$('toggle').onclick=()=>{if(move(cur))open(cur);else $('toggle').textContent=`Already ${n}`};
$('view').onkeydown=e=>{if(e.key==='ArrowLeft')step(-1);if(e.key==='ArrowRight')step(1)};

/* ---------- Clearing ---------- */
$('clear').onclick=()=>{const old=picked;picked=[];old.forEach(i=>{place(photos.get(i));label(photos.get(i))});status();remember()};
let armed;
$('wipe').onclick=async()=>{
  if(adding)return say('Wait until the photos finish loading.');
  if(!armed){$('wipe').textContent='Click again to remove';armed=setTimeout(()=>{armed=0;$('wipe').textContent='Remove all'},3000);return}
  clearTimeout(armed);armed=0;$('wipe').textContent='Remove all';
  photos.forEach(p=>{URL.revokeObjectURL(p.src);p.el.remove()});photos.clear();picked=[];status();remember();
  await store('readwrite',o=>o.clear()).catch(()=>{});
};

/* ---------- Shared album: opened from a link ---------- */
async function rpc(name,args){
  const r=await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`,{method:'POST',headers:{apikey:SUPABASE_KEY,'Content-Type':'application/json'},body:JSON.stringify(args)});
  const body=await r.json().catch(()=>null);
  if(!r.ok)throw Error(body?.message||'failed');
  return body;
}
const notice=t=>{$('notice').textContent=t;$('notice').hidden=false};
async function openAlbum(){
  $('add').hidden=$('howmany').hidden=$('wipe').hidden=true;status();notice('Loading');
  let a;
  try{a=await rpc('open_album',{p_token:token})}catch{return notice('Could not load the photos. Check your connection and reload.')}
  if(!a)return notice('This link is not active. Ask the person who sent it.');
  if(!a.photos.length)return notice('There are no photos here yet.');
  let old={};try{old=JSON.parse(localStorage.getItem(KEY+':'+token))||{}}catch{}
  const file=p=>`${SUPABASE_URL}/storage/v1/object/public/photos/${p}`;
  n=a.n;album={response:old.response||crypto.randomUUID()};
  document.title=$('title').textContent=a.title;$('who').value=old.name||'';
  const ids=new Set(a.photos.map(p=>p.id));
  picked=(old.picked||[]).filter(i=>ids.has(i));
  const rows=a.photos.map((p,i)=>({id:p.id,name:`Photo ${i+1}`,src:file(p.thumb),full:file(p.path),seq:i}));
  for(const i of picked)show(rows.find(p=>p.id===i));
  for(const p of rows)if(!photos.has(p.id))show(p);
  $('notice').hidden=true;$('send').hidden=false;status();
}
$('who').onchange=()=>remember();
$('send').onsubmit=async e=>{
  e.preventDefault();
  const name=$('who').value.trim();if(!name||picked.length!==n)return;
  $('sendBtn').disabled=true;$('sendBtn').textContent='Sending';
  try{
    remember();
    await rpc('send_picks',{p_token:token,p_response:album.response,p_name:name,p_photos:picked});
    say('Sent. You can change your picks and send again.');
  }catch(err){
    say({album_closed:'This album is closed now, so your picks were not sent.',bad_picks:'The album has changed. Reload the page and check your picks.',album_full:'This album cannot take more replies.'}[err.message]||'Not sent. Check your connection and try again.');
  }
  $('sendBtn').textContent='Send picks';status();
};
addEventListener('hashchange',()=>location.reload());

/* ---------- Start: open the shared album, or restore the last local session ---------- */
if(token)openAlbum();
else{
let saved={};try{saved=JSON.parse(localStorage.getItem(KEY))||{}}catch{}
n=saved.n||10;$('num').value=n;status();
store('readonly',o=>o.getAll()).then(rows=>{
  if(!rows.length)return;
  const now=picked;picked=[...(saved.picked||[]).filter(i=>rows.some(r=>r.id===i)),...now];
  rows.sort((a,b)=>a.seq-b.seq);
  seq=Math.max(seq,rows.at(-1).seq+1);
  const by=new Map(rows.map(r=>[r.id,r]));
  for(const i of picked)if(by.has(i)&&!photos.has(i))show(by.get(i));
  for(const r of rows)if(!photos.has(r.id))show(r);
  status();
}).catch(()=>{});
}
}
