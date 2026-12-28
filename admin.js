{
const $=i=>document.getElementById(i);
const page=$('page');
const el=(tag,props={},...kids)=>{const e=Object.assign(document.createElement(tag),props);e.append(...kids);return e};
let msgT;
const say=t=>{$('msg').textContent=t;$('msg').hidden=false;clearTimeout(msgT);msgT=setTimeout(()=>$('msg').hidden=true,4000)};
const many=(k,word)=>`${k} ${word}${k===1?'':'s'}`;
const ok=({data,error})=>{if(error)throw error;return data};
const field=(id,text,props)=>el('label',{htmlFor:id,textContent:text},el('input',{id,className:'field',required:true,...props}));

/* ---------- Sign in ---------- */
if(!SUPABASE_URL||!SUPABASE_KEY){
  page.append(el('p',{className:'big',textContent:'Not connected yet'}),el('p',{className:'soft',textContent:'Add the Supabase URL and publishable key to config.js.'}));
  throw Error('config.js is empty');
}
const db=supabase.createClient(SUPABASE_URL,SUPABASE_KEY);
const file=p=>db.storage.from('photos').getPublicUrl(p).data.publicUrl;

// An invite link looks like admin.html#invite=<code>. It lets a new person create an account.
let me=null,invite=(location.hash.match(/^#invite=([0-9a-f]{32})$/)||[])[1]||'';
const join=async code=>ok(await db.rpc('join_with',{p_invite:code}));

function signIn(fresh=!!invite){
  $('out').hidden=true;
  const go=el('button',{className:'solid',textContent:fresh?'Create account':'Sign in'});
  const form=el('form',{},field('email','Email',{type:'email',autocomplete:'username'}),field('password','Password',{type:'password',minLength:fresh?8:1,autocomplete:fresh?'new-password':'current-password'}),go);
  form.onsubmit=async e=>{
    e.preventDefault();go.disabled=true;
    const who={email:$('email').value.trim(),password:$('password').value};
    const {data,error}=fresh?await db.auth.signUp(who):await db.auth.signInWithPassword(who);
    if(error)say(error.message);
    else if(!data.session)say('Check your email to confirm the account, then sign in.');
    else return start();
    go.disabled=false;
  };
  const swap=el('button',{className:'soft',textContent:fresh?'I already have an account':'Create an account'});swap.onclick=()=>signIn(!fresh);
  page.replaceChildren(el('p',{className:'big',textContent:fresh?'Create your account':'Sign in'}),
    ...(fresh?[el('p',{className:'soft',textContent:'Then you can make albums and share them. The person who runs this app can access uploaded photos.'})]:[]),form,...(invite?[swap]:[]));
}
const start=async()=>{
  try{
    me=ok(await db.rpc('me'));
    if(!me.member&&invite&&await join(invite))me=ok(await db.rpc('me'));
    if(invite&&me.member){history.replaceState(null,'','admin.html');invite=''}
    if(me.member)await albums();else needInvite();
  }catch(e){console.error(e);say(e.message||'Something went wrong.')}
};
function needInvite(){
  $('out').hidden=false;
  page.replaceChildren(el('p',{className:'big',textContent:'You need an invite'}),el('p',{className:'soft',textContent:invite?'This invite link no longer works. Ask for a new one.':'Ask the person who runs this app for an invite link, and open it in this browser.'}));
}
$('out').onclick=async()=>{await db.auth.signOut();signIn()};
const guard=fn=>async(...a)=>{try{return await fn(...a)}catch(e){console.error(e);say(e.message||'Something went wrong.')}};

const LIMIT=300;             // photos per member, enforced in schema.sql

/* ---------- Photos: shrink, drop metadata such as location, upload ---------- */
async function shrink(im,side){
  const k=Math.min(1,side/Math.max(im.naturalWidth,im.naturalHeight)),c=document.createElement('canvas');
  c.width=Math.max(1,Math.round(im.naturalWidth*k));c.height=Math.max(1,Math.round(im.naturalHeight*k));
  const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.drawImage(im,0,0,c.width,c.height);
  return new Promise((yes,no)=>c.toBlob(b=>b?yes(b):no(Error('image')),'image/jpeg',.82));
}
async function uploadOne(uid,albumId,f,position){
  const src=URL.createObjectURL(f),im=new Image(),bucket=db.storage.from('photos');
  const base=`${uid}/${crypto.randomUUID()}/${crypto.randomUUID()}`,path=base+'.jpg',thumb=base+'-s.jpg';
  try{
    im.src=src;await im.decode();
    const opt={contentType:'image/jpeg',cacheControl:'31536000'};
    ok(await bucket.upload(path,await shrink(im,1600),opt));
    ok(await bucket.upload(thumb,await shrink(im,480),opt));
    ok(await db.from('photos').insert({album_id:albumId,name:f.name,path,thumb,position}));
  }catch(e){await bucket.remove([path,thumb]).catch(()=>{});throw e}
  finally{URL.revokeObjectURL(src)}
}
async function upload(albumId,files,start,progress){
  let done=0,failed=[],full=false;
  const uid=ok(await db.auth.getSession()).session.user.id;
  me=ok(await db.rpc('me'));
  if(!me.admin&&me.used+files.length>LIMIT){full=true;files=files.slice(0,Math.max(0,LIMIT-me.used))}
  const jobs=files.map((f,i)=>[f,start+i]);
  const leave=e=>e.preventDefault();addEventListener('beforeunload',leave);
  await Promise.all([0,1,2].map(async()=>{for(let j;j=jobs.shift();){try{await uploadOne(uid,albumId,...j)}catch(e){console.error(e);failed.push(j[0].name)}progress(++done)}}));
  removeEventListener('beforeunload',leave);
  if(full)say(`You can keep up to ${LIMIT} photos, so only the first ${files.length} were added.`);
  else if(failed.length)say(`${many(failed.length,'photo')} could not be added: ${failed.slice(0,3).join(', ')}${failed.length>3?' and more':''}`);
}
// A box that takes dropped photos and folders, with a button for photos.
function dropBox(onFiles){
  const input=el('input',{type:'file',id:'files',accept:'image/*',multiple:true,hidden:true}),choose=el('button',{type:'button',textContent:'Choose photos'});
  const note=el('p',{className:'soft',textContent:'or'}),box=el('div',{className:'drop'},el('strong',{textContent:'Drop photos or a folder here'}),note,choose,input);
  choose.onclick=()=>input.click();
  input.onchange=()=>{const f=[...input.files];input.value='';if(f.length)onFiles(f)};
  box.ondragover=()=>box.classList.add('over');
  box.ondragleave=e=>{if(!box.contains(e.relatedTarget))box.classList.remove('over')};
  box.ondrop=guard(async e=>{
    e.preventDefault();box.classList.remove('over');if(choose.disabled)return;
    const f=await droppedImages(e.dataTransfer);
    if(f.length)await onFiles(f);else say('No photos found there.');
  });
  return {box,note,choose};
}
for(const t of ['dragover','drop'])addEventListener(t,e=>e.preventDefault());   // a missed drop must not leave the page

/* ---------- Album list and new album ---------- */
async function albums(){
  $('out').hidden=false;
  me=ok(await db.rpc('me'));
  const list=ok(await db.from('albums').select('id,title,n,open,photos(count),responses(count)').order('created_at',{ascending:false}));
  const ul=el('ul',{className:'albums'});
  for(const a of list){
    const b=el('button',{},el('b',{textContent:a.title}),el('span',{textContent:`${a.n} of ${a.photos[0].count}, ${a.responses[0].count===1?'1 reply':a.responses[0].count+' replies'}${a.open?'':', closed'}`}));
    b.onclick=()=>guard(album)(a.id);ul.append(el('li',{},b));
  }
  let chosen=[];
  const drop=dropBox(f=>{
    const key=x=>[x.name,x.size,x.lastModified].join('|'),have=new Set(chosen.map(key));
    chosen=[...chosen,...f.filter(x=>!have.has(key(x)))];drop.note.textContent=`${many(chosen.length,'photo')} ready`;
  });
  const go=el('button',{className:'solid',textContent:'Create album'});
  const form=el('form',{},field('name','Title',{maxLength:100}),field('n','How many to pick',{type:'number',min:1,max:999,value:10}),drop.box,go);
  form.onsubmit=guard(async e=>{
    e.preventDefault();if(!chosen.length)return say('Add some photos first.');
    go.disabled=drop.choose.disabled=true;
    try{
      const a=ok(await db.from('albums').insert({title:$('name').value.trim(),n:+$('n').value}).select('id').single()),fs=chosen;
      go.textContent=`Uploading 0 of ${fs.length}`;
      await upload(a.id,fs,0,k=>go.textContent=`Uploading ${k} of ${fs.length}`);
      await album(a.id);
    }finally{go.disabled=drop.choose.disabled=false;go.textContent='Create album'}
  });
  page.replaceChildren(...(list.length?[el('h2',{textContent:'Albums'}),ul]:[]),el('h2',{textContent:'New album'}),
    ...(me.admin?[]:[el('p',{className:'soft',textContent:`${me.used} of ${LIMIT} photos used`})]),form,...(me.admin?inviteBox():[]));
}

function inviteBox(){
  const url=new URL('admin.html#invite='+me.invite,location.href).href,copy=el('button',{textContent:'Copy invite link'});
  copy.onclick=async()=>{try{await navigator.clipboard.writeText(url);say('Invite link copied.')}catch{say(url)}};
  const renew=el('button',{textContent:'Make a new link'});
  renew.onclick=guard(async()=>{ok(await db.rpc('new_invite'));await albums();say('The old invite link no longer works.')});
  return [el('h2',{textContent:'Invite people'}),el('p',{className:'soft',textContent:`Anyone with the invite link can sign up and make albums, up to ${LIMIT} photos each.`}),el('div',{className:'row'},copy,renew)];
}

/* ---------- One album: link, photos, replies ---------- */
async function album(id){
  const a=ok(await db.from('albums').select('*,photos(*),responses(*)').eq('id',id).single());
  a.photos.sort((x,y)=>x.position-y.position);a.responses.sort((x,y)=>y.updated_at.localeCompare(x.updated_at));
  const again=()=>guard(album)(id);

  const url=new URL('index.html#'+a.token,location.href).href;
  const link=el('input',{className:'field',readOnly:true,value:url,ariaLabel:'Album link'}),copy=el('button',{className:'solid',textContent:'Copy link'});
  copy.onclick=async()=>{try{await navigator.clipboard.writeText(url);say('Link copied.')}catch{link.select();say('Press Ctrl+C to copy.')}};
  const local=/^(localhost|127\.|\[::1\])/.test(location.hostname);

  const n=el('input',{id:'n2',className:'field',type:'number',min:1,max:999,value:a.n,ariaLabel:'How many to pick'});n.style.width='90px';n.style.flex='none';
  n.onchange=guard(async()=>{const v=Math.min(999,Math.max(1,Math.round(+n.value)||a.n));ok(await db.from('albums').update({n:v}).eq('id',id));say(`Now picking ${v}.`);again()});
  const toggle=el('button',{textContent:a.open?'Close link':'Reopen link'});
  toggle.onclick=guard(async()=>{ok(await db.from('albums').update({open:!a.open}).eq('id',id));again()});
  const more=dropBox(guard(async fs=>{
    more.choose.disabled=true;
    try{await upload(id,fs,(a.photos.at(-1)?.position??-1)+1,k=>more.note.textContent=`Uploading ${k} of ${fs.length}`)}finally{more.choose.disabled=false}
    again();
  }));
  const del=twice('Delete album',async()=>{
    // Files first: if this fails, the album is still here to try again.
    const paths=a.photos.flatMap(p=>[p.path,p.thumb]);
    for(let i=0;i<paths.length;i+=100)ok(await db.storage.from('photos').remove(paths.slice(i,i+100)));
    ok(await db.from('albums').delete().eq('id',id));say('Album deleted.');await albums();
  });

  const byId=new Map(a.photos.map(p=>[p.id,p]));
  const thumbs=ps=>el('div',{className:'thumbs'},...ps.map(p=>el('img',{src:file(p.thumb),alt:p.name,title:p.name,loading:'lazy'})));
  const replies=a.responses.map(r=>el('div',{className:'reply'},
    el('div',{className:'row'},el('b',{textContent:r.name}),el('span',{className:'soft',textContent:new Date(r.updated_at).toLocaleString('en',{dateStyle:'medium',timeStyle:'short'})}),
      twice('Delete',async()=>{ok(await db.from('responses').delete().eq('id',r.id));again()})),
    thumbs(r.photo_ids.map(i=>byId.get(i)).filter(Boolean))));
  const back=el('button',{className:'soft',textContent:'All albums'}),fresh=el('button',{className:'soft',textContent:'Refresh'});
  back.onclick=()=>guard(albums)();fresh.onclick=again;

  page.replaceChildren(back,el('p',{className:'big',textContent:a.title}),
    el('p',{className:'soft',textContent:a.open?'Anyone with this link can see the photos and pick.':'The link is closed. Nobody can open it.'}),
    el('div',{className:'link'},link,copy),
    ...(local?[el('p',{className:'soft',textContent:'This address works only on this computer. Share the one from the published site.'})]:[]),
    el('div',{className:'row'},el('label',{htmlFor:'n2',textContent:'How many to pick'},n),toggle,del),
    el('div',{className:'row'},el('h2',{textContent:a.responses.length?a.responses.length===1?'1 reply':`${a.responses.length} replies`:'No replies yet'}),fresh),...replies,
    el('h2',{textContent:many(a.photos.length,'photo')}),more.box,thumbs(a.photos));
  scrollTo(0,0);
}
function twice(text,fn){   // a delete needs a second click
  const b=el('button',{textContent:text});let t;
  b.onclick=guard(async()=>{
    if(!t){b.textContent='Click again to delete';t=setTimeout(()=>{t=0;b.textContent=text},3000);return}
    clearTimeout(t);t=0;b.disabled=true;try{await fn()}finally{b.disabled=false;b.textContent=text}});
  return b;
}

db.auth.getSession().then(({data})=>data.session?start():signIn());
}
