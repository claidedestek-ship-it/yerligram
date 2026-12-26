import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

/* ============================================================
   YERLİGRAM v8 — uygulama mantığı
   Supabase, E2EE (ECDH+AES-GCM) ve WebRTC korunmuştur.
   Yeni: mesaj silme (benden / herkesten), yanıtla, yazıyor…, çevrimiçi,
   gelen arama ekranı, gerçek bildirim sayfası, Web Push (web + Android),
   kullanıcı profilleri, takip önerileri.
   ============================================================ */
const SUPABASE_URL='https://ckrbftqrwtoqnkmgcnrz.supabase.co';
const SUPABASE_KEY='sb_publishable_qNJDsh6w0XqcPvDxCZxHdQ_tPLR2bl8';
/* Web Push VAPID GENEL anahtarı sunucudan (push-dispatch) alınır; gizli anahtar sadece sunucuda durur. */
let vapidKey=null;
async function getVapidKey(){
  if(vapidKey)return vapidKey;
  const r=await fetch(`${SUPABASE_URL}/functions/v1/push-dispatch?action=pubkey`,{headers:{apikey:SUPABASE_KEY}});
  const j=await r.json().catch(()=>({}));
  if(!j.ok||!j.key)throw new Error('Bildirim anahtarı sunucudan alınamadı.');
  return vapidKey=j.key;
}
const BUCKET='yerligram-media',MAX=50*1024*1024;
const POST_SEL='*,author:profiles!posts_user_id_fkey(username,display_name,avatar_url),media_assets(id,object_path,media_type,mime_type,created_at)';
const sb=createClient(SUPABASE_URL,SUPABASE_KEY);
let bootDone=false,user=null,profile=null,mode='login',composerType='post',feedRows=[],booted=false,pendingNav=null;
const urlCache=new Map(),postStore=new Map();
const $=id=>document.getElementById(id);
const msg=(id,t)=>{$(id).textContent=t};

/* ---------- yardımcılar ---------- */
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
const ic=(n,cls='')=>`<svg class="i ${cls}"><use href="#i-${n}"/></svg>`;
const GRADS=[['#e30a17','#ff6234'],['#7c5cff','#ec4899'],['#0e7c86','#2ebeaa'],['#f08010','#e8402a'],['#168050','#7ccf2e'],['#c2185b','#ff7043'],['#4a3fc7','#18a0c9'],['#b8311f','#f2b134']];
function hashStr(s){let h=0;for(const c of String(s)){h=(h*31+c.charCodeAt(0))>>>0}return h}
const gradOf=s=>{const g=GRADS[hashStr(s)%GRADS.length];return `linear-gradient(135deg,${g[0]},${g[1]})`};
function avatar(name,size=44,cls=''){const n=String(name||'?').replace(/^@/,'');const ph=photoMap.get(n);if(ph)return `<div class="av photo ${cls}" style="--s:${size}px"><img src="${ph}" alt=""></div>`;return `<div class="av ${cls}" style="--s:${size}px;background:${gradOf(n)}">${esc((n[0]||'?').toLocaleUpperCase('tr'))}</div>`}
let toastT;
window.toast=(s,kind='ok')=>{const t=$('toast');t.className='toast '+(kind==='err'?'err':'');t.innerHTML=ic(kind==='err'?'alert':'ok')+'<span>'+esc(s)+'</span>';void t.offsetWidth;t.classList.add('show');clearTimeout(toastT);toastT=setTimeout(()=>t.classList.remove('show'),2800)};
const toastErr=s=>toast(s,'err');
function timeAgo(d){const s=(Date.now()-new Date(d))/1000;if(s<60)return 'şimdi';if(s<3600)return Math.floor(s/60)+' dk';if(s<86400)return Math.floor(s/3600)+' sa';if(s<604800)return Math.floor(s/86400)+' gün';return new Date(d).toLocaleDateString('tr-TR',{day:'numeric',month:'short'})}
function listTime(d){const t=new Date(d),n=new Date();if(t.toDateString()===n.toDateString())return t.toLocaleTimeString('tr-TR',{hour:'2-digit',minute:'2-digit'});const y=new Date(n);y.setDate(n.getDate()-1);if(t.toDateString()===y.toDateString())return 'Dün';if(n-t<6*864e5)return t.toLocaleDateString('tr-TR',{weekday:'short'});return t.toLocaleDateString('tr-TR',{day:'2-digit',month:'2-digit'})}
function dayLabel(d){const t=new Date(d),n=new Date();if(t.toDateString()===n.toDateString())return 'Bugün';const y=new Date(n);y.setDate(n.getDate()-1);if(t.toDateString()===y.toDateString())return 'Dün';return t.toLocaleDateString('tr-TR',{day:'numeric',month:'long',year:t.getFullYear()===n.getFullYear()?undefined:'numeric'})}
const debounce=(fn,ms)=>{let t;return(...a)=>{clearTimeout(t);t=setTimeout(()=>fn(...a),ms)}};

/* ---------- alt panel (sheet) ---------- */
let sheetResolve=null;
function openSheet(html,{tall=false}={}){$('sheet').classList.toggle('over',$('storyViewer').classList.contains('show'));$('sheetBody').innerHTML=html;$('sheetPanel').classList.toggle('tall',tall);$('sheetPanel').querySelector('.grab').style.display=tall?'none':'';$('sheetPanel').scrollTop=0;$('sheet').classList.add('show')}
window.closeSheet=()=>{$('sheet').classList.remove('show');if(sheetResolve){const r=sheetResolve;sheetResolve=null;r(false)}};
function askConfirm({title,text,ok='Onayla',danger=false}){return new Promise(res=>{sheetResolve=res;openSheet(`<h2 class="sheet-title">${esc(title)}</h2><p class="sheet-sub">${esc(text)}</p><div class="sheet-actions"><button class="btn" onclick="closeSheet()">Vazgeç</button><button class="btn ${danger?'danger':'primary'}" onclick="sheetAnswer(true)">${esc(ok)}</button></div>`)})}
window.sheetAnswer=v=>{const r=sheetResolve;sheetResolve=null;$('sheet').classList.remove('show');r&&r(v)};
document.addEventListener('keydown',e=>{if(e.key==='Escape'){if($('sheet').classList.contains('show'))closeSheet();else if($('composer').classList.contains('show'))closeComposer();else if($('storyViewer').classList.contains('show'))closeStory()}});

/* ---------- görünüm (tema, vurgu rengi, sohbet duvar kâğıdı) ---------- */
const ACC_DOT={bayrak:['#e30a17','#ff6234','Bayrak'],cini:['#0e7c86','#2ebeaa','Çini'],lavanta:['#7c5cff','#ec4899','Lavanta'],orman:['#168050','#84cc16','Orman'],gunes:['#f08010','#facc15','Güneş']};
const WALLS=[['star','Çini'],['dots','Nokta'],['lines','Çizgi'],['none','Düz']];
function syncThemeIco(){const dark=document.documentElement.dataset.theme==='dark';$('themeIco')?.querySelector('use')?.setAttribute('href',dark?'#i-sun':'#i-moon')}
window.openTheme=()=>{
  const t=getTheme();
  openSheet(`<h2 class="sheet-title">Görünüm</h2><p class="sheet-sub">Tema, vurgu rengi ve sohbet duvar kâğıdı bu cihazda saklanır.</p>
    <div class="theme-modes">${[['light','sun','Açık'],['dark','moon','Koyu'],['auto','palette','Sistem']].map(([m,i,l])=>`<button class="${t.mode===m?'on':''}" onclick="setTheme({mode:'${m}'})">${ic(i,'sm')}${l}</button>`).join('')}</div>
    <label class="label">Vurgu rengi</label>
    <div class="swatches">${Object.entries(ACC_DOT).map(([k,v])=>`<button class="swatch ${t.accent===k?'on':''}" style="background:linear-gradient(135deg,${v[0]},${v[1]})" aria-label="${v[2]}" onclick="setTheme({accent:'${k}'})"></button>`).join('')}</div>
    <label class="label">Sohbet duvar kâğıdı</label>
    <div class="chips">${WALLS.map(([k,l])=>`<button class="chip ${t.wall===k?'on':''}" onclick="setTheme({wall:'${k}'})">${l}</button>`).join('')}</div>
    <div class="sheet-actions"><button class="btn primary" onclick="closeSheet()">Tamam</button></div>`);
};
window.setTheme=patch=>{const t={...getTheme(),...patch};if(patch.skin){t.accent='auto';if(patch.skin==='sade')t.mode='light'}else if(patch.mode){if(patch.mode==='light')t.skin='sade';else if(patch.mode==='auto')t.skin='auto';else if(t.skin==='auto')t.skin='cini'}try{localStorage.setItem('yerligram-theme3',JSON.stringify(t))}catch{}applyTheme(t);syncThemeIco();openTheme()};
window.quickTheme=()=>{const dark=document.documentElement.dataset.theme==='dark';const t={...getTheme(),skin:dark?'sade':'cini',mode:dark?'light':'dark',accent:'auto'};try{localStorage.setItem('yerligram-theme3',JSON.stringify(t))}catch{}applyTheme(t);syncThemeIco()};
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change',()=>{applyTheme(getTheme());syncThemeIco()});
syncThemeIco();

/* ---------- giriş / kayıt ---------- */
window.setAuthMode=m=>{mode=m;$('signupFields').classList.toggle('hidden',m!=='signup');$('authBtn').textContent=m==='login'?'Giriş yap':'Hesap oluştur';$('tabLogin').classList.toggle('on',m==='login');$('tabSignup').classList.toggle('on',m==='signup');$('password').autocomplete=m==='login'?'current-password':'new-password';msg('authStatus','')};
window.authenticate=async()=>{
  msg('authStatus','İşleniyor…');
  const email=$('email').value.trim(),password=$('password').value;
  if(!email||password.length<8){msg('authStatus','E-posta ve en az 8 karakterli şifre gir.');return}
  let r;
  if(mode==='signup'){
    const username=$('username').value.trim().toLowerCase();
    if(!/^[a-z0-9_]{3,20}$/.test(username)){msg('authStatus','Kullanıcı adı 3-20 karakter; harf, rakam ve _ kullan.');return}
    r=await sb.auth.signUp({email,password,options:{data:{username,display_name:$('display').value.trim()||username}}});
  }else r=await sb.auth.signInWithPassword({email,password});
  if(r.error){msg('authStatus',r.error.message);return}
  if(!r.data.session){
    if(mode==='signup'){setAuthMode('login');msg('authStatus','Hesabın oluşturuldu. Şimdi e-posta ve şifrenle giriş yap.');return}
    msg('authStatus','Oturum açılamadı. Supabase Auth ayarlarında e-posta doğrulamasının kapalı olduğunu kontrol et ve tekrar dene.');return
  }
  await boot(r.data.user);
};
['email','password','username','display'].forEach(id=>$(id).addEventListener('keydown',e=>{if(e.key==='Enter')authenticate()}));

async function boot(u){
  if(booted)return;booted=true;
  user=u;
  profile=(await sb.from('profiles').select('*').eq('id',u.id).single()).data;
  if(!profile){await new Promise(r=>setTimeout(r,600));profile=(await sb.from('profiles').select('*').eq('id',u.id).single()).data}
  $('auth').classList.add('hidden');$('app').classList.remove('hidden');$('nav').classList.remove('hidden');$('header').classList.remove('hidden');
  await refreshMe();
  if(applyGate()){watchGate();return}
  try{await initE2EE()}catch(e){toastErr('Şifreleme kurulamadı: '+e.message)}
  renderProfileHead();
  await Promise.all([loadHidden(),loadFollowing(),loadMutes(),loadStars(),loadArchived(),loadV8()]);purgeExpired();renderProfileHead();
  await loadFeed();await loadStories();loadProfile();loadSuggestions();refreshBell();subscribe();setupPush();applyAnnouncement();bootDone=true;renderPrayer();showWhatsNew();
  const nav=pendingNav||(location.search?location.href:null);pendingNav=null;if(nav)handleNav(nav);
}
function renderProfileHead(){
  const n=profile?.display_name||profile?.username||'Profilim';
  msg('myName',n);msg('myUser',profile?.username?'@'+profile.username:'');msg('myBio',profile?.bio||'');
  msg('sideName',n);msg('sideUser',profile?.username?'@'+profile.username:'');
  $('myAvatar').innerHTML=avatar(profile?.username||n,92);$('sideAv').innerHTML=avatar(profile?.username||n,42);
}

/* ---------- akış ---------- */
async function signedBatch(rows){
  await Promise.all(rows.flatMap(p=>(p.media_assets||[]).sort((a,b)=>String(a.created_at).localeCompare(String(b.created_at))).map(async m=>{if(!urlCache.has(m.object_path))urlCache.set(m.object_path,await signed(m.object_path))})));
}
async function signed(path){const {data}=await sb.storage.from(BUCKET).createSignedUrl(path,3600);return data?.signedUrl||null}
const urlOf=p=>{const m=p.media_assets?.[0];return m?urlCache.get(m.object_path):null};
const likedSet=new Set(),savedSet=new Set(),likeCount=new Map(),commentCount=new Map();
let exploreRows=[],exploreFilter='all',blockedIds=new Set();

async function loadFeed(){
  const {data,error}=await sb.from('posts').select(POST_SEL).is('archived_at',null).order('created_at',{ascending:false}).limit(40);
  if(error){$('posts').innerHTML=`<div class="empty">${ic('alert')}<b>Akış yüklenemedi</b>${esc(error.message)}</div>`;return}
  const {data:blocked}=await sb.from('user_blocks').select('target_user_id').eq('blocker_id',user.id);
  blockedIds=new Set((blocked||[]).map(x=>x.target_user_id));
  feedRows=(data||[]).filter(p=>!blockedIds.has(p.user_id));
  await Promise.all([signedBatch(feedRows),loadPolls('post_id',feedRows.map(p=>p.id))]);
  feedRows.forEach(p=>postStore.set(p.id,p));
  $('posts').innerHTML=feedRows.map(postHtml).join('')||`<div class="empty">${ic('image')}<b>Henüz gönderi yok</b>İlk gönderiyi sen paylaş!</div>`;

  renderReels();
  exploreRows=feedRows;renderExplore();
  loadReactions(feedRows.map(p=>p.id));
}
const loadFeedSoon=debounce(()=>user&&loadFeed(),900);
function tileKind(p){const m=p.media_assets?.[0];return urlOf(p)&&m?m.media_type:'text'}
function renderExplore(){
  const rows=exploreRows.filter(p=>exploreFilter==='all'||tileKind(p)===exploreFilter);
  $('explorePosts').innerHTML=rows.map(tileHtml).join('')||`<div class="empty" style="grid-column:1/-1">${ic('image')}<b>Burada henüz bir şey yok</b></div>`;
}
window.setExploreFilter=f=>{exploreFilter=f;document.querySelectorAll('#exploreChips .chip').forEach(c=>c.classList.toggle('on',c.dataset.f===f));renderExplore()};
function tileHtml(p){
  const m=p.media_assets?.[0],url=urlOf(p);
  const pin=p.pinned_at&&!p.archived_at?`<span class="tpin" title="Sabitlenmiş">${ic('pin','sm')}</span>`:'';
  if(!url||!m)return `<button class="tile txt" style="background:${gradOf(p.id)}" onclick="viewPost('${p.id}')">${esc((p.caption||'').slice(0,70))}${pin}</button>`;
  if(m.media_type==='video')return `<button class="tile" onclick="viewPost('${p.id}')"><video src="${url}#t=0.1" muted playsinline preload="metadata"></video><span class="tag">${ic('play','sm')}</span>${pin}</button>`;
  return `<button class="tile" onclick="viewPost('${p.id}')"><img src="${url}" loading="lazy" alt="">${p.media_assets.length>1?`<span class="tag">${ic('copy','sm')}</span>`:''}${pin}</button>`;
}
async function loadReactions(ids){
  if(!ids.length)return;
  try{
    const {data}=await sb.from('post_likes').select('post_id,user_id').in('post_id',ids);
    likeCount.clear();likedSet.clear();
    for(const r of data||[]){likeCount.set(r.post_id,(likeCount.get(r.post_id)||0)+1);if(r.user_id===user.id)likedSet.add(r.post_id)}
    const {data:cm}=await sb.from('post_comments').select('post_id').in('post_id',ids);
    commentCount.clear();for(const r of cm||[])commentCount.set(r.post_id,(commentCount.get(r.post_id)||0)+1);
    const {data:sv}=await sb.from('saved_posts').select('post_id').eq('user_id',user.id).in('post_id',ids);
    savedSet.clear();for(const r of sv||[])savedSet.add(r.post_id);
  }catch(e){console.warn(e)}
  ids.forEach(paintReaction);
}
function paintReaction(id){
  document.querySelectorAll(`.post[data-id="${id}"],.reel-card[data-id="${id}"]`).forEach(art=>{
    art.querySelector('.act-like')?.classList.toggle('on',likedSet.has(id));
    art.querySelector('.act-save')?.classList.toggle('saved',savedSet.has(id));
    const p=postStore.get(id),n=p?.hide_likes&&p.user_id!==user.id?0:likeCount.get(id)||0;const el=art.querySelector('.n');if(el)el.textContent=cnt(n);
    const c=art.querySelector('.nc');if(c)c.textContent=cnt(commentCount.get(id)||0);
  });
}
function pillHtml(id,flat){
  return `<div class="pill${flat?' flat':''}"><button class="act-like" onclick="likePost('${id}')" aria-label="Beğen">${ic('heart')}<span class="n"></span></button><button onclick="commentPost('${id}')" aria-label="Yorum yap">${ic('comment')}</button><button onclick="sharePost('${id}')" aria-label="Paylaş">${ic('share')}</button><span class="sp"></span><button class="act-save" onclick="savePost('${id}')" aria-label="Kaydet">${ic('bookmark')}</button></div>`;
}
function postHtml(p){
  const m=p.media_assets?.[0],url=urlOf(p),name=p.author?.username||'kullanıcı';
  let media='',flat='';
  if(url&&m&&p.media_assets.length>1){media=carousel(p);flat=pillHtml(p.id,true)}
  else if(url&&m){
    if(m.media_type==='video'){media=`<div class="pmedia"><video src="${url}" controls playsinline preload="metadata"></video></div>`;flat=pillHtml(p.id,true)}
    else media=`<div class="pmedia" ondblclick="likePost('${p.id}',true)"><img src="${url}" loading="lazy" alt="">${ic('heart','fill burst')}${pillHtml(p.id)}</div>`;
  }else media=`<div class="pmedia" ondblclick="likePost('${p.id}',true)"><div class="ptext" style="background:${gradOf(p.id)}"><span>${rich(p.caption)}</span></div>${ic('heart','fill burst')}${pillHtml(p.id)}</div>`;
  const cap=(url&&m)&&p.caption?`<div class="cap"><b>${esc(p.author?.display_name||name)}</b>${rich(p.caption)}</div>`:'';
  const poll=pollHtml(postPolls.get(p.id));
  return `<article class="post" data-id="${p.id}">
    <div class="phead"><button class="av-btn" data-id="${p.user_id}" onclick="openUser(this.dataset.id)" style="display:flex;align-items:center;gap:12px;flex:1;min-width:0;text-align:left">${avatar(name,44)}<span class="who"><b>@${esc(name)}</b><small>${timeAgo(p.created_at)}</small></span></button><button class="icon-btn plain" aria-label="Kullanıcı işlemleri" onclick="postMenu('${p.id}')">${ic('more')}</button></div>
    ${media}${flat}
    ${cap||poll?`<div class="pbody">${cap}${poll}</div>`:''}
  </article>`;
}

/* ---------- klipler (Instagram tarzı) ---------- */
let reelMuted=false,reelObserver=null;
const cnt=n=>n>=1e6?(n/1e6).toFixed(1).replace('.0','')+' Mn':n>=1e4?Math.round(n/1e3)+' B':n>=1e3?(n/1e3).toFixed(1).replace('.0','')+' B':n?String(n):'';
function reelCardHtml(p){
  const name=p.author?.username||'kullanıcı',u=urlOf(p),own=p.user_id===user.id;
  const showFollow=!own&&!followingSet.has(p.user_id);
  return `<article class="reel-card" data-id="${p.id}" data-uid="${p.user_id}">
    <video class="reel-video" src="${u}" loop playsinline preload="metadata" aria-label="Klip"></video>
    <div class="reel-hit" onclick="reelTap(event,'${p.id}')"></div>
    ${ic('heart','fill burst')}<span class="reel-flash">${ic('play','fill')}</span>
    <div class="reel-gradient"></div>
    <div class="reel-info">
      <div class="reel-user"><button class="reel-av" data-id="${p.user_id}" onclick="openUser(this.dataset.id)">${avatar(name,38,'round')}<b>${esc(name)}</b></button>${showFollow?`<button class="reel-follow" data-uid="${p.user_id}" onclick="toggleFollow('${p.user_id}')">Takip et</button>`:''}</div>
      ${p.caption?`<p class="reel-cap" onclick="this.classList.toggle('open')">${rich(p.caption)}</p>`:''}
      <div class="reel-audio">${ic('music','sm')}<span>Orijinal ses · ${esc(name)}</span></div>
    </div>
    <div class="reel-side">
      <button class="act-like" onclick="likePost('${p.id}')" aria-label="Beğen">${ic('heart')}<span class="n"></span></button>
      <button onclick="commentPost('${p.id}')" aria-label="Yorumlar">${ic('comment')}<span class="nc"></span></button>
      <button onclick="sharePost('${p.id}')" aria-label="Paylaş">${ic('share')}</button>
      <button class="act-save" onclick="savePost('${p.id}')" aria-label="Kaydet">${ic('bookmark')}</button>
      <button onclick="postMenu('${p.id}')" aria-label="Diğer">${ic('more')}</button>
      <span class="reel-disc">${avatar(name,30)}</span>
    </div>
    <div class="reel-prog" onclick="reelSeek(event)"><i></i></div>
  </article>`;
}
function renderReels(){
  const list=$('reelList');
  const cur=list.querySelector('.reel-card.cur')?.dataset.id;
  const html=feedRows.filter(p=>p.post_type==='reel'&&urlOf(p)&&p.media_assets?.[0]?.media_type==='video').map(reelCardHtml).join('');
  list.innerHTML=html||`<div class="empty">${ic('clips')}<b>Henüz klip yok</b>Sağ üstteki kamerayla ilk klibi paylaş.</div>`;
  if(cur){const el=list.querySelector(`.reel-card[data-id="${cur}"]`);if(el)list.scrollTop=el.offsetTop}
  setupReelPlayback();paintMute();
  feedRows.forEach(p=>paintReaction(p.id));
}
function paintMute(){const b=$('reelMute');if(b){b.innerHTML=ic(reelMuted?'voloff':'vol');b.setAttribute('aria-label',reelMuted?'Sesi aç':'Sesi kapat')}}
window.toggleReelMute=()=>{reelMuted=!reelMuted;document.querySelectorAll('#reelList video').forEach(v=>{v.muted=reelMuted});paintMute();const v=document.querySelector('#reelList .reel-card.cur video');if(v&&v.paused)v.play().catch(()=>{})};
function playReel(v){
  v.muted=reelMuted;
  const pr=v.play();
  if(pr&&pr.catch)pr.catch(()=>{if(!v.muted){reelMuted=true;document.querySelectorAll('#reelList video').forEach(x=>{x.muted=true});paintMute();v.play().catch(()=>{});toast('Sesi açmak için hoparlör simgesine dokun')}});
}
function setupReelPlayback(){
  if(reelObserver)reelObserver.disconnect();
  const cards=[...document.querySelectorAll('#reelList .reel-card')];if(!cards.length)return;
  reelObserver=new IntersectionObserver(es=>{
    for(const e of es){
      const c=e.target,v=c.querySelector('video');
      if(e.isIntersecting&&e.intersectionRatio>=.7){
        document.querySelectorAll('#reelList .reel-card.cur').forEach(x=>x!==c&&x.classList.remove('cur'));c.classList.add('cur');
        if($('reels').classList.contains('active'))playReel(v);
      }else{v.pause();if(e.intersectionRatio===0)try{v.currentTime=0}catch{}}
    }
  },{root:$('reelList'),threshold:[0,.7,1]});
  cards.forEach(c=>{
    reelObserver.observe(c);
    const v=c.querySelector('video'),bar=c.querySelector('.reel-prog i');
    v.addEventListener('timeupdate',()=>{if(v.duration)bar.style.width=(v.currentTime/v.duration*100)+'%'});
    v.addEventListener('loadedmetadata',()=>{if(v.videoWidth&&v.videoWidth/v.videoHeight>.9)v.classList.add('fit')});
  });
}
const tapSt={};
function flashReel(card,icon){const f=card.querySelector('.reel-flash');f.innerHTML=ic(icon,'fill');f.classList.remove('go');void f.offsetWidth;f.classList.add('go')}
window.reelTap=(e,id)=>{
  const card=e.currentTarget.closest('.reel-card'),s=tapSt[id]||(tapSt[id]={});
  if(s.t){clearTimeout(s.t);s.t=null;likePost(id,true);return}
  s.t=setTimeout(()=>{s.t=null;const v=card.querySelector('video');if(v.paused){v.play().catch(()=>{});flashReel(card,'play')}else{v.pause();flashReel(card,'pause')}},250);
};
window.reelSeek=e=>{e.stopPropagation();const c=e.currentTarget,v=c.closest('.reel-card').querySelector('video'),r=c.getBoundingClientRect();if(v.duration)v.currentTime=Math.max(0,Math.min(1,(e.clientX-r.left)/r.width))*v.duration};

/* ---------- oluşturucu ---------- */
let previewUrl=null;
window.openCreate=()=>{
  const it=(t,i,l,c)=>`<button onclick="closeSheet();openComposer('${t}')"><span class="ico" style="background:${c}">${ic(i)}</span>${l}</button>`;
  openSheet(`<h2 class="sheet-title">Ne paylaşmak istersin?</h2><p class="sheet-sub">Bir şey seç, gerisi kolay.</p><div class="create-grid" style="grid-template-columns:repeat(2,1fr)">${it('post','image','Gönderi','linear-gradient(135deg,#e30a17,#ff6234)')}${it('text','type','Yazı','linear-gradient(135deg,#7c5cff,#ec4899)')}${it('story','camera','Hikâye','linear-gradient(135deg,#f08010,#facc15)')}${it('reel','clips','Klip','linear-gradient(135deg,#0e7c86,#2ebeaa)')}</div>`);
};
window.openComposer=type=>{
  composerType=type;const text=type==='text';
  $('composerTitle').textContent=type==='story'?'Hikâye paylaş':type==='reel'?'Klip paylaş':text?'Yazı paylaş':'Gönderi oluştur';
  $('composerSub').textContent=type==='reel'?'Dikey bir video seç.':type==='story'?'24 saat sonra kaybolur.':text?'Aklındakini yaz.':'Bir fotoğraf ya da video seç.';
  $('pickRow').classList.toggle('hidden',text);$('fileName').classList.toggle('hidden',text);
  clearPick();msg('uploadStatus','');$('caption').value='';$('caption').placeholder=text?'Ne düşünüyorsun? (@kişi, #etiket)':'Bir açıklama yaz… (@kişi, #etiket)';
  const vis=type==='story'?[['public','Herkese açık'],['followers','Takipçiler'],['close_friends','★ Yakın arkadaşlar']]:[['public','Herkese açık'],['followers','Takipçiler'],['private','Sadece ben']];
  $('visibility').innerHTML=vis.map(([v,l])=>`<option value="${v}">${l}</option>`).join('');
  setPoll(false);$('pollToggle').classList.toggle('hidden',type==='reel');
  setAsk(false);$('askToggle').classList.toggle('hidden',type!=='story');
  setStk(false);$('stkToggle').classList.toggle('hidden',type!=='story');
  $('mediaFile').multiple=type==='post';$('mediaFile').accept=type==='reel'?'video/*':'image/*,video/*';
  $('composer').classList.add('show');
};
function clearPick(){picks.forEach(p=>URL.revokeObjectURL(p.url));picks=[];$('mediaFile').value='';if(previewUrl){URL.revokeObjectURL(previewUrl);previewUrl=null}$('preview').classList.remove('on');$('preview').innerHTML='';msg('fileName','Henüz dosya seçilmedi')}
window.clearPick=clearPick;
window.cameraChosen=input=>{const f=input.files?.[0];if(!f)return;const dt=new DataTransfer();dt.items.add(f);$('mediaFile').files=dt.files;fileChosen();input.value=''};
window.fileChosen=()=>{
  let files=[...($('mediaFile').files||[])];
  if(!files.length){clearPick();return}
  if(composerType!=='post')files=files.slice(0,1);
  msg('uploadStatus','');
  if(files.length>10){files=files.slice(0,10);msg('uploadStatus','En fazla 10 dosya; ilk 10 tanesi alındı.')}
  if(files.some(f=>f.size>MAX)){clearPick();msg('uploadStatus','Her dosya en fazla 50 MB olabilir.');return}
  picks.forEach(p=>URL.revokeObjectURL(p.url));
  picks=files.map(file=>({file,url:URL.createObjectURL(file),filter:'none',text:'',x:.5,y:.82,color:'#ffffff'}));
  paintPicks();
};
window.closeComposer=()=>$('composer').classList.remove('show');
async function uploadMedia(file,visibility,postId=null){
  if(file.size>MAX)throw new Error('Dosya 50 MB sınırını aşıyor.');
  const ext=(file.name.split('.').pop()||'bin').toLowerCase().replace(/[^a-z0-9]/g,'');
  const path=`${user.id}/${crypto.randomUUID()}.${ext}`;
  const {error}=await sb.storage.from(BUCKET).upload(path,file,{contentType:file.type||'application/octet-stream',upsert:false,cacheControl:'31536000'});
  if(error)throw error;
  const type=file.type.startsWith('image/')?'image':file.type.startsWith('video/')?'video':file.type.startsWith('audio/')?'audio':'document';
  const ins=await sb.from('media_assets').insert({owner_id:user.id,object_path:path,media_type:type,mime_type:file.type||'application/octet-stream',size_bytes:file.size,visibility,post_id:postId}).select().single();
  if(ins.error){await sb.storage.from(BUCKET).remove([path]);throw ins.error}
  return ins.data;
}
window.publish=async()=>{
  let file=picks[0]?.file;const visibility=$('visibility').value;
  let caption=$('caption').value.trim(),poll,ask,stk=[];
  try{poll=readPoll();ask=composerType==='story'?readAsk():null;if(composerType==='story')stk=await readStk()}catch(e){msg('uploadStatus',e.message);return}
  if(composerType==='text'){
    if(!caption&&poll)caption=poll.question;
    if(!caption){msg('uploadStatus','Önce bir şeyler yaz.');return}
  }else{
    if(!file){msg('uploadStatus','Önce fotoğraf veya video seç.');return}
    if(file.size>MAX){msg('uploadStatus','Dosya 50 MB sınırını aşıyor.');return}
  }
  msg('uploadStatus','Yükleniyor…');$('publishBtn').disabled=true;
  try{
    let target;
    const files=[];
    if(composerType!=='text')for(const p of picks)files.push(await renderPick(p));
    file=files[0];
    if(files.some(f=>f.size>MAX))throw new Error('Dosya 50 MB sınırını aşıyor.');
    if(composerType==='story'){
      const media=await uploadMedia(file,visibility);
      const {data,error}=await sb.from('stories').insert({user_id:user.id,media_id:media.id,caption,visibility}).select().single();
      if(error)throw error;target={story_id:data?.id};
    }else if(composerType==='text'){
      const {data,error}=await sb.from('posts').insert({user_id:user.id,caption,visibility,post_type:'post'}).select().single();
      if(error)throw error;target={post_id:data?.id};
    }else{
      const {data:post,error}=await sb.from('posts').insert({user_id:user.id,caption,visibility,post_type:composerType}).select().single();
      if(error)throw error;for(const [i,f] of files.entries()){if(files.length>1)msg('uploadStatus',`Yükleniyor… ${i+1}/${files.length}`);await uploadMedia(f,visibility,post.id)}target={post_id:post.id};
    }
    let pollErr=null;
    if(poll)pollErr=(await sb.from('polls').insert({...target,...poll})).error;
    if(ask){const {error}=await sb.from('story_questions').insert({story_id:target.story_id,prompt:ask});if(error)pollErr=error}
    if(stk.length){const {error}=await sb.from('story_stickers').insert(stk.map(k=>({...k,story_id:target.story_id})));if(error)pollErr=error}
    closeComposer();clearPick();$('caption').value='';setPoll(false);setAsk(false);setStk(false);
    if(pollErr)toastErr('Paylaşıldı ama anket/soru/çıkartma eklenemedi: '+pollErr.message);else toast('Paylaşıldı!');
    await loadFeed();await loadStories();renderProfTab();
  }catch(e){msg('uploadStatus',e.message||'Yükleme hatası')}
  finally{$('publishBtn').disabled=false}
};

/* ---------- hikâyeler ve medya görüntüleyici ---------- */
async function loadStories(){
  const {data,error}=await sb.from('stories').select('*,author:profiles!stories_user_id_fkey(username,display_name),media_assets(object_path,media_type)').gt('expires_at',new Date().toISOString()).order('created_at',{ascending:false}).limit(40);
  const add=`<button class="story add" onclick="openComposer('story')"><span class="sav">${avatar(profile?.username||'?',64)}<span class="plus">${ic('plus')}</span></span><span class="name">Hikâyen</span></button>`;
  if(error){$('stories').innerHTML=add;return}
  const items=[];
  for(const s of data||[]){if(blockedIds.has(s.user_id)||!s.media_assets)continue;items.push({...s,url:await signed(s.media_assets.object_path)})}
  window.storyCache=items;
  await Promise.all([loadPolls('story_id',items.map(s=>s.id)),loadAsks(items.map(s=>s.id)),loadStickers(items.map(s=>s.id))]);
  const seen=new Set(),rail=[];
  for(const s of items){if(seen.has(s.user_id))continue;seen.add(s.user_id);rail.push(s)}
  $('stories').innerHTML=add+rail.map(s=>{
    const name=s.author?.username||'kullanıcı',seen=items.filter(x=>x.user_id===s.user_id).every(x=>seenList().includes(x.id));
    const cf=items.some(x=>x.user_id===s.user_id&&x.visibility==='close_friends');
    return `<button class="story${cf?' cf':''}${seen?' seen':''}" data-uid="${s.user_id}" onclick="viewStory('${s.id}')" aria-label="${esc(name)} hikâyesi${cf?' (yakın arkadaşlar)':''}"><span class="sav">${avatar(name,64)}</span><span class="name">${esc(name)}</span></button>`;
  }).join('');
}
const sv={list:[],i:0,timer:null};
function seenList(){try{return JSON.parse(localStorage.getItem('yg-seen-'+user.id)||'[]')}catch{return []}}
function markSeen(s){try{const l=seenList();if(!l.includes(s.id)){l.push(s.id);localStorage.setItem('yg-seen-'+user.id,JSON.stringify(l.slice(-400)))}const all=(window.storyCache||[]).filter(x=>x.user_id===s.user_id);if(all.length&&all.every(x=>l.includes(x.id)))document.querySelector(`.story[data-uid="${s.user_id}"]`)?.classList.add('seen')}catch{}}
window.viewStory=id=>{
  const first=(window.storyCache||[]).find(x=>x.id===id);if(!first)return;
  sv.list=window.storyCache.filter(x=>x.user_id===first.user_id).reverse();
  sv.i=sv.list.findIndex(x=>x.id===id);$('storyViewer').classList.add('show');showStory();
};
function showStory(){
  clearTimeout(sv.timer);
  const s=sv.list[sv.i];if(!s){closeStory();return}
  markSeen(s);
  const vid=s.media_assets.media_type==='video',name=s.author?.username||'kullanıcı',own=s.user_id===user.id,hl=s.hl;
  const poll=hl?null:storyPolls.get(s.id),ask=hl?null:storyAsks.get(s.id);
  const bars=sv.list.map((_,k)=>`<i class="${k<sv.i?'done':''}"><b></b></i>`).join('');
  const meta=hl?`<small>${esc(hl.title)}</small>`:`<small>${timeAgo(s.created_at)}</small>${s.visibility==='close_friends'?`<span class="cf-badge">${ic('star','sm fill')}Yakın arkadaşlar</span>`:''}`;
  let foot='';
  if(hl){if(own)foot=`<div class="vfoot own"><button class="vviewers" onclick="hlManage('${hl.id}','${s.media_id}')">${ic('edit','sm')}Koleksiyonu düzenle</button></div>`}
  else if(own)foot=`<div class="vfoot own"><button class="vviewers" onclick="storyViewers('${s.id}')">${ic('eye','sm')}<span id="svCount">Görüntüleyenler</span></button>${s.visibility!=='close_friends'?`<button class="vviewers" onclick="addToHighlight('${s.id}')">${ic('star','sm')}Öne çıkar</button>`:''}</div>`;
  else foot=`<div class="vfoot"><input class="input" id="svReply" placeholder="@${esc(name)} kişisine yanıt yaz…" maxlength="500" autocomplete="off"><button class="vlike" id="svLike" onclick="likeStory('${s.id}')" aria-label="Beğen">${ic('heart')}</button><button class="vsend hidden" id="svSend" onclick="replyStory('${s.id}')" aria-label="Gönder">${ic('send')}</button></div>`;
  $('storyBox').innerHTML=`<div class="vbars">${bars}</div><div class="vtop">${avatar(name,38)}<b>@${esc(name)}</b>${meta}<button class="x" onclick="closeStory()" aria-label="Kapat">${ic('close','sm')}</button></div>`
    +(vid?`<video src="${s.url}" autoplay playsinline></video>`:`<img src="${s.url}" alt="">`)
    +(s.caption?`<div class="vcap">${esc(s.caption)}</div>`:'')
    +`<div class="vtap l" onclick="storyStep(-1)"></div><div class="vtap r" onclick="storyStep(1)"></div>`
    +(poll?`<div class="vpoll">${pollHtml(poll)}</div>`:'')+(ask?askHtml(s,ask,own):'')+stickersHtml(s,own)+foot;
  if(own&&!hl)paintSlider(s.id);
  setupStoryFoot(s);$('askInput')?.addEventListener('focus',pauseStory);
  const bar=$('storyBox').querySelectorAll('.vbars i')[sv.i];
  const run=sec=>{bar.style.setProperty('--dur',sec+'s');requestAnimationFrame(()=>requestAnimationFrame(()=>bar.classList.add('run')))};
  if(vid){const v=$('storyBox').querySelector('video');v.onloadedmetadata=()=>run(v.duration||8);v.onended=()=>storyStep(1)}
  else{const sec=poll||ask||storyStk.has(s.id)?12:6;run(sec);sv.timer=setTimeout(()=>storyStep(1),sec*1000)}
  if(!own&&!hl)sb.from('story_views').upsert({story_id:s.id,viewer_id:user.id});
}
function pauseStory(){clearTimeout(sv.timer);$('storyBox').querySelectorAll('.vbars i.run').forEach(b=>{const fill=b.firstElementChild;fill.style.width=getComputedStyle(fill).width;b.classList.remove('run')});$('storyBox').querySelector('video')?.pause()}
window.resumeStory=()=>{closeSheet();showStory()};
async function setupStoryFoot(s){
  if(s.hl)return;
  if(s.user_id===user.id){
    sb.from('story_views').select('viewer_id',{count:'exact',head:true}).eq('story_id',s.id).then(({count})=>{const c=$('svCount');if(c&&sv.list[sv.i]?.id===s.id)c.textContent=(count||0)+' görüntüleme'});return;
  }
  const inp=$('svReply');if(!inp)return;
  inp.addEventListener('focus',pauseStory);
  inp.addEventListener('input',()=>{$('svSend').classList.toggle('hidden',!inp.value.trim());$('svLike').classList.toggle('hidden',!!inp.value.trim())});
  inp.addEventListener('keydown',e=>{if(e.key==='Enter')replyStory(s.id)});
  inp.addEventListener('blur',()=>{if(!inp.value.trim()&&sv.list[sv.i]?.id===s.id)showStory()});
  const {data}=await sb.from('story_likes').select('story_id').eq('story_id',s.id).eq('user_id',user.id).maybeSingle();
  if(data&&$('svLike')){$('svLike').classList.add('on');$('svLike').innerHTML=ic('heart','fill')}
}
window.likeStory=async id=>{
  const b=$('svLike'),on=b?.classList.contains('on');
  const {error}=on?await sb.from('story_likes').delete().eq('story_id',id).eq('user_id',user.id):await sb.from('story_likes').insert({story_id:id,user_id:user.id});
  if(error&&error.code!=='23505'){toastErr(error.message);return}
  b.classList.toggle('on',!on);b.innerHTML=ic('heart',!on?'fill':'');
};
window.replyStory=async id=>{
  const inp=$('svReply'),text=inp?.value.trim();if(!text)return;
  const s=sv.list[sv.i];if(!s||s.id!==id)return;
  inp.disabled=true;
  try{
    const roomId=await ensureDirectRoom(s.user_id);
    const c=await getRoomCrypto(s.user_id,roomId);
    const enc=await encryptText(buildBody({text,reply:{n:'Hikâyene yanıt',t:s.caption||'Hikâye'}}),c.key);
    const {error}=await sb.from('chat_messages').insert({room_id:roomId,sender_id:user.id,...enc});
    if(error)throw error;
    inp.value='';toast('Yanıt gönderildi');inp.blur();
  }catch(e){toastErr('Yanıt gönderilemedi: '+e.message)}
  inp.disabled=false;
};
window.storyViewers=async id=>{
  clearTimeout(sv.timer);
  const [{data:v},{data:l}]=await Promise.all([sb.from('story_views').select('viewer_id,viewed_at').eq('story_id',id).order('viewed_at',{ascending:false}).limit(100),sb.from('story_likes').select('user_id').eq('story_id',id)]);
  const ids=[...new Set((v||[]).map(x=>x.viewer_id))];
  const {data:ps}=ids.length?await sb.from('profiles').select('id,username,display_name').in('id',ids):{data:[]};
  const pm=Object.fromEntries((ps||[]).map(p=>[p.id,p])),liked=new Set((l||[]).map(x=>x.user_id));
  openSheet(`<h2 class="sheet-title">Görüntüleyenler</h2><p class="sheet-sub">${ids.length} kişi gördü · ${liked.size} beğeni</p>`+(ids.map(u=>`<div class="userrow"><span style="display:flex;align-items:center;gap:12px;flex:1;min-width:0">${avatar(pm[u]?.username,42)}<span class="who"><b>@${esc(pm[u]?.username||'kullanıcı')}</b><small>${timeAgo((v||[]).find(x=>x.viewer_id===u)?.viewed_at)}</small></span></span>${liked.has(u)?`<span class="vhrt">${ic('heart','fill')}</span>`:''}</div>`).join('')||`<div class="empty"><b>Henüz kimse görmedi</b></div>`)+`<div class="sheet-actions"><button class="btn primary" onclick="closeSheet();showStory()">Tamam</button></div>`);
};
window.storyStep=d=>{sv.i+=d;if(sv.i<0)sv.i=0;showStory()};
window.closeStory=()=>{clearTimeout(sv.timer);$('storyViewer').classList.remove('show');const once=$('storyBox').querySelector('img[data-once]');if(once)URL.revokeObjectURL(once.src);$('storyBox').innerHTML=''};
window.viewPost=id=>{
  const p=postStore.get(id);if(!p)return;
  const m=p.media_assets?.[0],u=urlOf(p),name=p.author?.username||'kullanıcı';
  $('storyBox').innerHTML=`<div class="vtop">${avatar(name,38)}<b>@${esc(name)}</b><button class="x" style="margin-left:auto" onclick="postMenu('${p.id}')" aria-label="Diğer">${ic('more','sm')}</button><button class="x" style="margin-left:6px" onclick="closeStory()" aria-label="Kapat">${ic('close','sm')}</button></div>`
    +(u&&m?(p.media_assets.length>1?carousel(p):m.media_type==='video'?`<video src="${u}" controls autoplay playsinline></video>`:`<img src="${u}" alt="">`):`<div class="ptext" style="width:100%;background:${gradOf(p.id)}"><span>${rich(p.caption)}</span></div>`)
    +(postPolls.get(p.id)?`<div class="vpoll">${pollHtml(postPolls.get(p.id))}</div>`:'')
    +(u&&p.caption?`<div class="vcap">${rich(p.caption)}</div>`:'');
  $('storyViewer').classList.add('show');
};
async function openPostById(id){
  if(!postStore.has(id)){
    const {data}=await sb.from('posts').select(POST_SEL).eq('id',id).maybeSingle();
    if(!data){toastErr('Gönderi bulunamadı veya silinmiş.');return}
    await Promise.all([signedBatch([data]),loadPolls('post_id',[id])]);postStore.set(id,data);
  }
  viewPost(id);
}

/* ---------- beğeni / kaydet / yorum / paylaş ---------- */
window.likePost=async(id,fromDouble=false)=>{
  if(fromDouble){document.querySelectorAll(`.post[data-id="${id}"] .burst,.reel-card[data-id="${id}"] .burst`).forEach(b=>{b.classList.remove('go');void b.getBoundingClientRect();b.classList.add('go')});if(likedSet.has(id))return}
  const was=likedSet.has(id);
  if(was){likedSet.delete(id);likeCount.set(id,Math.max(0,(likeCount.get(id)||1)-1))}else{likedSet.add(id);likeCount.set(id,(likeCount.get(id)||0)+1)}
  paintReaction(id);
  const {error}=was?await sb.from('post_likes').delete().eq('post_id',id).eq('user_id',user.id):await sb.from('post_likes').insert({post_id:id,user_id:user.id});
  if(error&&error.code!=='23505'){if(was){likedSet.add(id);likeCount.set(id,(likeCount.get(id)||0)+1)}else{likedSet.delete(id);likeCount.set(id,Math.max(0,(likeCount.get(id)||1)-1))}paintReaction(id);toastErr(error.message)}
};
window.savePost=async id=>{
  if(savedSet.has(id)){const {error}=await sb.from('saved_posts').delete().eq('post_id',id).eq('user_id',user.id);if(!error){savedSet.delete(id);paintReaction(id);toast('Kayıttan çıkarıldı');if(profTab==='saved')renderProfTab()}else toastErr('İşlem yapılamadı');return}
  const {error}=await sb.from('saved_posts').insert({post_id:id,user_id:user.id});
  if(error&&error.code!=='23505'){toastErr(error.message);return}
  savedSet.add(id);paintReaction(id);toast('Kaydedildi');
};
window.sharePost=async id=>{
  openSheet(`<h2 class="sheet-title">Paylaş</h2><div class="menu"><button class="menu-item acc" onclick="shareToChat('${id}')"><span class="ico">${ic('chat')}</span><div><b>Mesajla gönder</b><small>Bir sohbete ya da gruba (şifreli)</small></div></button><button class="menu-item" onclick="shareLink('${id}')"><span class="ico">${ic('share')}</span><div><b>Bağlantıyı paylaş</b><small>Kopyala ya da başka uygulamada aç</small></div></button></div>`);
};
window.shareLink=async id=>{
  closeSheet();const p=postStore.get(id);const data={title:'YERLİGRAM',text:(p?.caption||'YERLİGRAM gönderisi').slice(0,120),url:location.origin+location.pathname};
  try{if(navigator.share){await navigator.share(data)}else{await navigator.clipboard.writeText(data.url);toast('Bağlantı kopyalandı')}}catch{}
};
window.commentPost=async id=>{
  const cp=postStore.get(id);
  if(cp?.comments_off&&cp.user_id!==user.id){openSheet(`<h2 class="sheet-title">Yorumlar</h2><div class="empty">${ic('lock')}<b>Yorumlar kapalı</b></div>`);return}
  openSheet(`<h2 class="sheet-title">Yorumlar</h2><div class="comments" id="cmtList"><div class="skel" style="height:44px"></div></div><div class="cmt-form"><input class="input" id="cmtInput" placeholder="Yorum ekle…" maxlength="500" autocomplete="off"><button class="send" id="cmtSend" aria-label="Gönder">${ic('send')}</button></div>`);
  const send=async()=>{const body=$('cmtInput').value.trim();if(!body)return;$('cmtSend').disabled=true;const {error}=await sb.from('post_comments').insert({post_id:id,user_id:user.id,body});$('cmtSend').disabled=false;if(error){toastErr(error.message);return}$('cmtInput').value='';commentCount.set(id,(commentCount.get(id)||0)+1);paintReaction(id);toast('Yorum eklendi');loadComments(id)};
  $('cmtSend').onclick=send;$('cmtInput').addEventListener('keydown',e=>{if(e.key==='Enter')send()});
  loadComments(id);
};
async function loadComments(id){
  const box=$('cmtList');if(!box)return;
  const {data,error}=await sb.from('post_comments').select('id,body,user_id,created_at,pinned_at').eq('post_id',id).order('created_at',{ascending:true}).limit(100);
  if(error||!data?.length){box.innerHTML=`<div class="muted" style="text-align:center;padding:18px 0">${error?'Yorumlar yüklenemedi.':'Henüz yorum yok. İlk yorumu sen yap!'}</div>`;return}
  const uids=[...new Set(data.map(c=>c.user_id))];
  const [{data:ps},{data:lk}]=await Promise.all([sb.from('profiles').select('id,username').in('id',uids),sb.from('comment_likes').select('comment_id,user_id').in('comment_id',data.map(c=>c.id))]);
  const names=Object.fromEntries((ps||[]).map(p=>[p.id,p.username]));
  const likes={};for(const l of lk||[])(likes[l.comment_id]??=[]).push(l.user_id);
  const postOwner=postStore.get(id)?.user_id;
  data.sort((a,b)=>(!!b.pinned_at)-(!!a.pinned_at));
  box.innerHTML=data.map(c=>{
    const n=names[c.user_id]||'kullanıcı',ls=likes[c.id]||[],mine=ls.includes(user.id),canDel=c.user_id===user.id||postOwner===user.id;
    return `<div class="cmt">${avatar(n,36)}<div style="flex:1;min-width:0"><p><b>${esc(n)}</b>${rich(c.body)}</p><small>${c.pinned_at?'📌 Sabit · ':''}${postOwner===user.id&&restrictedSet.has(c.user_id)?'Kısıtlı · ':''}${timeAgo(c.created_at)}${postOwner===user.id?` · <button class="lnk" data-c="${c.id}" data-p="${id}" data-on="${c.pinned_at?0:1}" onclick="pinComment(this.dataset.c,this.dataset.p,this.dataset.on)">${c.pinned_at?'Sabitlemeyi kaldır':'Sabitle'}</button>`:''}${canDel?` · <button class="lnk" data-c="${c.id}" data-p="${id}" onclick="delComment(this.dataset.c,this.dataset.p)">Sil</button>`:''}</small></div><button class="clike ${mine?'on':''}" data-c="${c.id}" data-p="${id}" aria-label="Beğen" onclick="likeComment(this.dataset.c,this.dataset.p)">${ic('heart',mine?'fill':'')}${ls.length?`<i>${ls.length}</i>`:''}</button></div>`;
  }).join('');
  box.scrollTop=data[0]?.pinned_at?0:box.scrollHeight;
}
window.likeComment=async(cid,pid)=>{
  const btn=document.querySelector(`.clike[data-c="${cid}"]`),on=btn?.classList.contains('on');
  const {error}=on?await sb.from('comment_likes').delete().eq('comment_id',cid).eq('user_id',user.id):await sb.from('comment_likes').insert({comment_id:cid,user_id:user.id});
  if(error&&error.code!=='23505'){toastErr(error.message);return}
  loadComments(pid);
};
window.delComment=async(cid,pid)=>{
  const {data,error}=await sb.from('post_comments').delete().eq('id',cid).select('id');
  if(error||!data?.length){toastErr(error?error.message:'Yorum silinemedi.');return}
  commentCount.set(pid,Math.max(0,(commentCount.get(pid)||1)-1));paintReaction(pid);toast('Yorum silindi');loadComments(pid);
};

/* ---------- profil / takip / keşfet ---------- */
const followingSet=new Set();
async function loadFollowing(){try{const {data:fr}=await sb.from('follow_requests').select('target_id').eq('requester_id',user.id);requestedSet.clear();(fr||[]).forEach(r=>requestedSet.add(r.target_id))}catch{}try{const {data}=await sb.from('follows').select('following_id').eq('follower_id',user.id);followingSet.clear();(data||[]).forEach(r=>followingSet.add(r.following_id))}catch{}}
async function fetchPostsBy(uid){
  const {data}=await sb.from('posts').select(POST_SEL).eq('user_id',uid).is('archived_at',null).order('pinned_at',{ascending:false,nullsFirst:false}).order('created_at',{ascending:false}).limit(60);
  const rows=data||[];await Promise.all([signedBatch(rows),loadPolls('post_id',rows.map(p=>p.id))]);rows.forEach(p=>postStore.set(p.id,p));return rows;
}
let savedFolder=null,savedRows=[];
window.setFolder=f=>{savedFolder=f||null;renderProfTab()};
async function fetchSaved(){
  const {data}=await sb.from('saved_posts').select('post_id,folder').eq('user_id',user.id);
  savedRows=data||[];if(savedFolder&&!savedRows.some(r=>r.folder===savedFolder))savedFolder=null;
  const ids=savedRows.filter(r=>!savedFolder||r.folder===savedFolder).map(r=>r.post_id);if(!ids.length)return [];
  const {data:ps}=await sb.from('posts').select(POST_SEL).in('id',ids).is('archived_at',null).order('created_at',{ascending:false});
  const rows=ps||[];await Promise.all([signedBatch(rows),loadPolls('post_id',rows.map(p=>p.id))]);rows.forEach(p=>postStore.set(p.id,p));return rows;
}
let profTab='posts',ownRows=[];
window.setProfTab=t=>{profTab=t;document.querySelectorAll('#profTabs button').forEach(b=>b.classList.toggle('on',b.dataset.t===t));renderProfTab()};
async function renderProfTab(){
  if(!user)return;
  let rows;
  if(profTab==='saved')rows=await fetchSaved();
  else{ownRows=await fetchPostsBy(user.id);msg('postCount',ownRows.length);rows=ownRows.filter(p=>profTab==='reels'?p.post_type==='reel':p.post_type!=='reel')}
  const folders=profTab==='saved'?[...new Set(savedRows.map(r=>r.folder).filter(Boolean))]:[];
  $('folderChips').innerHTML=folders.length?['',...folders].map(f=>`<button class="chip ${(savedFolder||'')===f?'on':''}" data-f="${esc(f)}" onclick="setFolder(this.dataset.f)">${esc(f||'Hepsi')}</button>`).join(''):'';
  const emptyTxt={posts:'Henüz gönderin yok',reels:'Henüz klibin yok',saved:'Kaydettiğin gönderi yok'}[profTab];
  $('myPosts').innerHTML=rows.map(tileHtml).join('')||`<div class="empty" style="grid-column:1/-1">${ic(profTab==='saved'?'bookmark':'image')}<b>${emptyTxt}</b></div>`;
}
async function loadProfile(){
  const a=await sb.from('follows').select('*',{count:'exact',head:true}).eq('following_id',user.id);
  const b=await sb.from('follows').select('*',{count:'exact',head:true}).eq('follower_id',user.id);
  msg('followerCount',a.count||0);msg('followingCount',b.count||0);
  renderProfTab();renderHighlights('myHL',user.id);
}
window.editProfile=()=>{
  openSheet(`<h2 class="sheet-title">Profili düzenle</h2><label class="label" for="epName">Görünen ad</label><input class="input" id="epName" maxlength="40" value="${esc(profile?.display_name||'')}"><label class="label" for="epBio">Biyografi</label><textarea class="input" id="epBio" maxlength="200" rows="3">${esc(profile?.bio||'')}</textarea><div class="sheet-actions"><button class="btn" onclick="pickAvatar()">${ic('camera','sm')}Fotoğraf seç</button>${photoMap.has(profile?.username)?'<button class="btn danger" onclick="removeAvatar()">Fotoğrafı kaldır</button>':''}</div><p class="small" style="margin-top:8px">Kimlerin göremeyeceğini Ayarlar → Gizlilik’ten seçersin.</p><div class="sheet-actions"><button class="btn" onclick="closeSheet()">Vazgeç</button><button class="btn primary" onclick="saveProfile()">Kaydet</button></div>`);
};
window.saveProfile=async()=>{
  const name=$('epName').value.trim(),bio=$('epBio').value.trim();
  const {error}=await sb.from('profiles').update({display_name:name,bio}).eq('id',user.id);
  if(error){toastErr(error.message);return}
  profile.display_name=name;profile.bio=bio;renderProfileHead();closeSheet();toast('Profil güncellendi');
};
const requestedSet=new Set();
const followLabel=id=>followingSet.has(id)?'Takiptesin':requestedSet.has(id)?'İstek gönderildi':'Takip et';
const followBtn=(id,cls='')=>`<button class="btn sm ${followingSet.has(id)||requestedSet.has(id)?'':'primary'} ${cls}" data-follow="${id}" onclick="toggleFollow('${id}')">${followLabel(id)}</button>`;
function paintFollow(){document.querySelectorAll('[data-follow]').forEach(b=>{const f=followingSet.has(b.dataset.follow);b.textContent=followLabel(b.dataset.follow);b.classList.toggle('primary',!f&&!requestedSet.has(b.dataset.follow))});document.querySelectorAll('.reel-follow').forEach(b=>{b.hidden=followingSet.has(b.dataset.uid)})}
window.toggleFollow=async id=>{
  if(requestedSet.has(id)){
    const {error}=await sb.from('follow_requests').delete().eq('requester_id',user.id).eq('target_id',id);
    if(error){toastErr(error.message);return}
    requestedSet.delete(id);paintFollow();toast('İstek geri çekildi');return;
  }
  const was=followingSet.has(id);
  if(!was){
    const {data:t}=await sb.from('profiles').select('is_private').eq('id',id).maybeSingle();
    if(t?.is_private){
      const {error}=await sb.from('follow_requests').insert({requester_id:user.id,target_id:id});
      if(error&&error.code!=='23505'){toastErr('İstek gönderilemedi: '+error.message);return}
      requestedSet.add(id);paintFollow();toast('Takip isteği gönderildi');return;
    }
  }
  if(was)followingSet.delete(id);else followingSet.add(id);paintFollow();
  const {error}=was?await sb.from('follows').delete().eq('follower_id',user.id).eq('following_id',id):await sb.from('follows').insert({follower_id:user.id,following_id:id});
  if(error&&error.code!=='23505'){if(was)followingSet.add(id);else followingSet.delete(id);paintFollow();toastErr('Takip işlemi yapılamadı');return}
  toast(was?'Takipten çıkıldı':'Takip edildi');loadProfile();
};
const userRow=p=>`<div class="userrow"><button data-id="${p.id}" onclick="openUser(this.dataset.id)" style="display:flex;align-items:center;gap:12px;flex:1;min-width:0;text-align:left">${avatar(p.username,48)}<span class="who"><b>@${esc(p.username)}</b><small>${esc(p.display_name||'')}</small></span></button>${p.id!==user.id?followBtn(p.id):''}</div>`;
window.searchUsers=async()=>{
  const q=$('search').value.trim().replace(/[,%()]/g,'');
  $('exploreMain').classList.toggle('hidden',q.length>=2);
  if(q.length<2){$('searchResults').innerHTML='';return}
  const {data}=await sb.from('profiles').select('id,username,display_name').ilike('username',`%${q}%`).limit(15);
  $('searchResults').innerHTML=(data||[]).map(userRow).join('')||`<div class="empty">${ic('search')}<b>Kullanıcı bulunamadı</b></div>`;
};
async function loadSuggestions(){
  try{
    const {data}=await sb.from('profiles').select('id,username,display_name').neq('id',user.id).limit(40);
    const list=(data||[]).filter(p=>!followingSet.has(p.id)&&!blockedIds.has(p.id)).slice(0,10);
    $('suggestions').innerHTML=list.map(p=>`<div class="sug"><button data-id="${p.id}" onclick="openUser(this.dataset.id)" style="display:flex;flex-direction:column;align-items:center;gap:6px;max-width:100%">${avatar(p.username,64)}<b>@${esc(p.username)}</b><small>${esc(p.display_name||'Yeni üye')}</small></button>${followBtn(p.id)}</div>`).join('')||`<div class="muted" style="padding:10px">Şimdilik öneri yok.</div>`;
    $('railSug').innerHTML=list.slice(0,5).map(userRow).join('')||`<div class="muted" style="padding:6px 0">Şimdilik öneri yok.</div>`;
  }catch{}
}
window.openUser=async id=>{
  if(!id)return;
  if(id===user.id){closeSheet();go('profile');return}
  openSheet(`<div class="skel" style="height:300px;border-radius:0"></div>`,{tall:true});
  const [{data:p},fa,fb,posts]=await Promise.all([
    sb.from('profiles').select('id,username,display_name,bio,is_private').eq('id',id).maybeSingle(),
    sb.from('follows').select('*',{count:'exact',head:true}).eq('following_id',id),
    sb.from('follows').select('*',{count:'exact',head:true}).eq('follower_id',id),
    fetchPostsBy(id)
  ]);
  if(!p){closeSheet();toastErr('Kullanıcı bulunamadı.');return}
  openSheet(`<div class="u-banner"><button class="icon-btn" onclick="closeSheet()" aria-label="Kapat">${ic('close')}</button></div>
    <div class="pinfo">${avatar(p.username,92)}<h2 class="pname">${esc(p.display_name||p.username)}</h2><div class="puser">@${esc(p.username)}</div>${p.bio?`<p class="pbio">${esc(p.bio)}</p>`:''}
    <div class="pstats"><div><b>${posts.length}</b><small>Gönderi</small></div><div><b>${fa.count||0}</b><small>Takipçi</small></div><div><b>${fb.count||0}</b><small>Takip</small></div></div>
    <div class="prow">${followBtn(id,'')}<button class="btn" data-id="${id}" data-u="${esc(p.username)}" onclick="closeSheet();openDirect(this.dataset.id,this.dataset.u)">${ic('chat','sm')}Mesaj</button><button class="icon-btn" style="flex:none" onclick="userSafetyMenu('${id}')" aria-label="İşlemler">${ic('more')}</button></div></div>
    <div class="hl-row hidden" id="userHL" style="padding:14px 16px 0"></div>
    <div class="mosaic plain" style="padding:18px 16px 0">${p.is_private&&!followingSet.has(id)?`<div class="empty" style="grid-column:1/-1">${ic('lock')}<b>Bu hesap gizli</b>Gönderilerini görmek için takip isteği gönder.</div>`:posts.map(tileHtml).join('')||`<div class="empty" style="grid-column:1/-1">${ic('image')}<b>Henüz gönderi yok</b></div>`}</div>`,{tall:true});
  document.querySelector('#sheetBody .prow .btn[data-follow]')?.classList.remove('sm');
  renderHighlights('userHL',id);
};
window.signOut=async()=>{try{await removeSubRow()}catch{};await sb.auth.signOut();location.reload()};

/* ---------- bildirimler sayfası ---------- */
const NK={like:['heart','gönderini beğendi','#e11d48'],comment:['comment','gönderine yorum yaptı','#0e7c86'],follow:['userplus','seni takip etmeye başladı','#7c5cff'],story_view:['image','hikâyeni görüntüledi','#f08010'],clip:['clips','yeni bir klip paylaştı','#e30a17'],story_reply:['chat','hikâyene yanıt verdi','#168050'],follow_request:['userplus','sana takip isteği gönderdi','#7c5cff'],story_like:['heart','hikâyeni beğendi','#e11d48'],comment_like:['heart','yorumunu beğendi','#e11d48'],group_add:['users','seni bir gruba ekledi','#168050'],mention:['at','senden bahsetti','#7c5cff'],follow_accept:['userplus','takip isteğini kabul etti','#168050'],admin_request:['shield','yönetici paneline girmek istiyor','#e30a17'],story_answer:['chat','soru kutuna cevap yazdı','#0e7c86']};
async function refreshBell(){
  try{const {count}=await sb.from('notifications').select('*',{count:'exact',head:true}).eq('user_id',user.id).is('read_at',null).neq('kind','message');setDot('.dot-bell',(count||0)>0)}catch{}
}
const setDot=(sel,on)=>document.querySelectorAll(sel).forEach(d=>d.classList.toggle('on',on));
async function loadNotices(){
  const box=$('notices');
  const {data,error}=await sb.from('notifications').select('id,actor_id,kind,post_id,story_id,read_at,created_at').eq('user_id',user.id).neq('kind','message').order('created_at',{ascending:false}).limit(60);
  if(error){box.innerHTML=`<div class="empty">${ic('alert')}<b>Bildirimler yüklenemedi</b>${esc(error.message)}</div>`;return}
  const reqHtml=await followRequestsHtml();
  if(!data?.length&&!reqHtml){box.innerHTML=`<div class="empty">${ic('bell')}<b>Her şey sakin</b>Beğeni, yorum ve takipler burada görünecek.</div>`;setDot('.dot-bell',false);return}
  const ids=[...new Set(data.map(n=>n.actor_id).filter(Boolean))];
  const {data:ps}=ids.length?await sb.from('profiles').select('id,username').in('id',ids):{data:[]};
  const names=Object.fromEntries((ps||[]).map(p=>[p.id,p.username]));
  box.innerHTML=reqHtml+data.map(n=>{
    const k=NK[n.kind]||['bell','bir işlem yaptı','#888'],name=names[n.actor_id]||'Biri';
    return `<button class="notif ${n.read_at?'':'new'}" data-k="${n.kind}" data-a="${n.actor_id||''}" data-p="${n.post_id||''}" onclick="notifTap(this)"><span class="ava">${avatar(name,48)}<span class="kind" style="background:${k[2]}">${ic(k[0])}</span></span><span class="txt"><b>@${esc(name)}</b> ${k[1]}<br><small>${timeAgo(n.created_at)}</small></span></button>`;
  }).join('');
  const unread=data.filter(n=>!n.read_at).map(n=>n.id);
  if(unread.length){setDot('.dot-bell',false);sb.from('notifications').update({read_at:new Date().toISOString()}).in('id',unread).then(()=>{})}
}
window.notifTap=el=>{const {k,a,p}=el.dataset;if(k==='admin_request'){openAdmin('team');return}if(k==='story_answer'){go('feed');return}if(k==='group_add'){go('dm');return}if(p&&(k==='comment'||k==='comment_like'))commentPost(p);else if(p)openPostById(p);else if(a)openUser(a)};


/* ============================================================
   YÖNETİCİ: ban, bakım modu, duyuru, şikâyet kuyruğu
   ============================================================ */
let ME={ok:false,admin:false,owner:false,banned:false,maintenance:{},announcement:{}};
async function refreshMe(){try{const {data,error}=await sb.rpc('yg_me');if(!error&&data?.ok)ME=data}catch{}return ME}
function applyGate(){
  const g=$('gate'),m=ME.maintenance||{};
  if(ME.banned){
    g.innerHTML=`<div class="gate-card"><span class="gate-ico bad">${ic('ban')}</span><h2>Hesabın askıya alındı</h2><p>${esc(ME.ban_reason||'Topluluk kurallarını ihlal ettiğin için hesabın kapatıldı.')}</p><button class="btn danger" onclick="signOut()">Çıkış yap</button></div>`;
    g.classList.remove('hidden');return true;
  }
  if(m.on&&!ME.admin){
    g.innerHTML=`<div class="gate-card"><span class="gate-ico">${ic('wrench')}</span><h2>Bakımdayız</h2><p>${esc(m.message||'YERLİGRAM kısa bir bakımda. Birazdan tekrar dene.')}</p><button class="btn primary" onclick="retryGate()">Tekrar dene</button><button class="btn" onclick="signOut()">Çıkış yap</button></div>`;
    g.classList.remove('hidden');return true;
  }
  g.classList.add('hidden');g.innerHTML='';return false;
}
let gateTimer=null;
function watchGate(){
  if(gateTimer)return;
  gateTimer=setInterval(async()=>{await refreshMe();if(!applyGate()){clearInterval(gateTimer);gateTimer=null;if(!bootDone)location.reload()}},15000);
}
window.retryGate=async()=>{await refreshMe();if(!applyGate()&&!bootDone)location.reload()};
function applyAnnouncement(){
  const t=(ME.announcement?.text||'').trim();let dis='';try{dis=localStorage.getItem('yerligram-ann')||''}catch{}
  const key=String(hashStr(t));let h='';
  const mb=$('maintBar');mb.classList.toggle('hidden',!(ME.admin&&ME.maintenance?.on));
  if(t&&dis!==key)h+=`<div class="announce">${ic('megaphone')}<span>${esc(t)}</span><button class="icon-btn plain" onclick="dismissAnn('${key}')" aria-label="Kapat">${ic('close')}</button></div>`;
  $('announce').innerHTML=h;
}
window.dismissAnn=k=>{try{localStorage.setItem('yerligram-ann',k)}catch{}applyAnnouncement()};
window.maintOff=async()=>{
  const {error}=await sb.rpc('yg_admin_set_maintenance',{p_on:false,p_msg:''});
  if(error){toastErr(error.message);return}
  await refreshMe();applyAnnouncement();toast('Bakım modu kapatıldı');
};
/* Panel kilidi: her açılışta (10 dakikada bir) şifre istenir. Asıl yetki sunucuda app_admins tablosunda denetlenir. */
let unlockedAt=0,unlockTab='stats';
window.requestAdmin=async()=>{
  const ok=await askConfirm({title:'Yönetici erişimi iste',text:'İsteğin uygulama sahibine gider. O onaylamadan panele giremezsin.',ok:'İstek gönder'});
  if(!ok)return;
  const {error}=await sb.rpc('yg_admin_request');
  if(error){toastErr(error.message);return}
  await refreshMe();toast('İsteğin uygulama sahibine gönderildi');
};
window.unlockAdmin=async()=>{
  const pw=$('admPass').value;if(!pw)return;
  $('admGo').disabled=true;
  const {data}=await sb.auth.getUser();
  const {error}=await sb.auth.signInWithPassword({email:data?.user?.email,password:pw});
  if(error){$('admGo').disabled=false;toastErr('Şifre yanlış.');return}
  unlockedAt=Date.now();closeSheet();openAdmin(unlockTab);
};
let admTab='stats',admQ='',admRep='pending';
window.openAdmin=(keep=false)=>{
  if(!ME.admin)return;
  if(typeof keep==='string')admTab=keep;else if(!keep)admTab='stats';
  if(Date.now()-unlockedAt>6e5){
    unlockTab=admTab;
    openSheet(`<h2 class="sheet-title">Panel kilitli</h2><p class="sheet-sub">Devam etmek için yönetici paneli şifresini gir.</p><input class="input" type="password" id="admPass" placeholder="Yönetici şifresi" autocomplete="off" onkeydown="if(event.key==='Enter')unlockAdmin()"><div class="sheet-actions"><button class="btn" onclick="closeSheet()">Vazgeç</button><button class="btn primary" id="admGo" onclick="unlockAdmin()">Gir</button></div>`);return;
  }
  openSheet('<div id="adm"></div>',{tall:true});admRender();
};
function admShell(body){
  const tabs=[['stats','Özet'],['users','Kullanıcılar'],['reports','Şikâyetler'],['site','Site'],...(ME.owner?[['team','Onaylar']]:[])];
  $('adm').innerHTML=`<div class="adm-head"><h2 class="sheet-title" style="margin:0">Yönetici paneli</h2><button class="icon-btn plain" onclick="closeSheet()" aria-label="Kapat">${ic('close')}</button></div><div class="adm-tabs">${tabs.map(([k,l])=>`<button class="${admTab===k?'on':''}" onclick="admGo('${k}')">${l}</button>`).join('')}</div><div class="adm-body" id="admBody">${body}</div>`;
}
window.admGo=t=>{admTab=t;admRender()};
async function admRender(){
  admShell('<div class="skel" style="height:70px"></div>');
  try{
    if(admTab==='stats')await admStats();else if(admTab==='users')await admUsers();else if(admTab==='reports')await admReports();else if(admTab==='team'&&ME.owner)await admTeam();else admSite();
  }catch(e){$('admBody').innerHTML=`<div class="empty">${ic('alert')}<b>Yüklenemedi</b>${esc(e.message)}</div>`}
}
async function admStats(){
  const {data,error}=await sb.rpc('yg_admin_stats');if(error)throw error;
  const L=[['users','Kullanıcı'],['posts','Gönderi'],['comments','Yorum'],['messages','Mesaj'],['stories','Aktif hikâye'],['push','Bildirim cihazı'],['reports','Bekleyen şikâyet'],['banned','Banlı']];
  $('admBody').innerHTML=`<div class="adm-stats">${L.map(([k,l])=>`<div><b>${data[k]??0}</b><small>${l}</small></div>`).join('')}</div><p class="small" style="margin-top:14px">Mesaj içerikleri uçtan uca şifreli olduğu için yöneticiler de okuyamaz; sadece sayıları görünür.</p>`;
}
async function admUsers(){
  $('admBody').innerHTML=`<div class="searchbar" style="margin-bottom:12px">${ic('search')}<input class="input" id="admSearch" placeholder="Kullanıcı ara…" value="${esc(admQ)}" autocomplete="off"></div><div id="admList"></div>`;
  $('admSearch').addEventListener('input',debounce(e=>{admQ=e.target.value.trim().replace(/[,%()]/g,'');admUserList()},300));
  await admUserList();
}
async function admUserList(){
  const box=$('admList');if(!box)return;
  const {data,error}=await sb.rpc('yg_admin_users',{p_q:admQ});
  if(error){box.innerHTML=`<div class="empty">${esc(error.message)}</div>`;return}
  box.innerHTML=(data||[]).map(u=>`<div class="adm-user">${avatar(u.username,42)}<div class="who"><b>@${esc(u.username)} ${u.is_admin?'<span class="tag">Yönetici</span>':''}${u.banned?'<span class="tag bad">Banlı</span>':''}</b><small>${esc(u.display_name||'')} · ${u.posts} gönderi · ${new Date(u.created_at).toLocaleDateString('tr-TR')}</small>${u.banned&&u.ban_reason?`<small class="bad">Sebep: ${esc(u.ban_reason)}</small>`:''}</div>${u.is_admin||u.id===user.id?'':u.banned?`<button class="btn sm" data-id="${u.id}" onclick="admUnban(this.dataset.id)">Banı kaldır</button>`:`<button class="btn sm danger" data-id="${u.id}" data-u="${esc(u.username)}" onclick="admBan(this.dataset.id,this.dataset.u)">Banla</button>`}</div>`).join('')||`<div class="empty">${ic('search')}<b>Kullanıcı yok</b></div>`;
}
window.admBan=(id,name)=>{
  openSheet(`<h2 class="sheet-title">@${esc(name)} banlansın mı?</h2><p class="sheet-sub">Hesap anında kapanır; giriş yapamaz, yeni içerik üretemez ve bildirim almaz. İstediğin zaman kaldırabilirsin.</p><label class="label">Sebep (kullanıcıya gösterilir)</label><textarea class="input" id="banReason" rows="3" maxlength="200" placeholder="Örn. Spam / taciz"></textarea><div class="sheet-actions"><button class="btn" onclick="openAdmin(true)">Vazgeç</button><button class="btn danger" data-id="${id}" onclick="admBanDo(this.dataset.id)">Banla</button></div>`);
};
window.admBanDo=async id=>{
  const {error}=await sb.rpc('yg_admin_ban',{p_user:id,p_reason:$('banReason').value});
  if(error){toastErr(error.message);return}
  toast('Kullanıcı banlandı');openAdmin(true);
};
window.admUnban=async id=>{const {error}=await sb.rpc('yg_admin_unban',{p_user:id});if(error){toastErr(error.message);return}toast('Ban kaldırıldı');admUserList()};
async function admReports(){
  const F=[['pending','Bekleyen'],['reviewing','İnceleniyor'],['resolved','Çözüldü'],['dismissed','Reddedildi'],['all','Hepsi']];
  const {data,error}=await sb.rpc('yg_admin_reports',{p_status:admRep});if(error)throw error;
  $('admBody').innerHTML=`<div class="chips" style="margin-bottom:12px">${F.map(([k,l])=>`<button class="chip ${admRep===k?'on':''}" onclick="admRep='${k}';admRender()">${l}</button>`).join('')}</div>`+((data||[]).map(r=>`<div class="adm-card"><div class="top"><b>@${esc(r.reporter||'?')} → @${esc(r.target||'?')}</b><small>${timeAgo(r.created_at)}</small></div><p>${esc(r.reason||'—')}</p><small class="muted">${r.post_id?'Gönderi şikâyeti':r.message_id?'Mesaj şikâyeti (içerik şifreli)':'Kullanıcı şikâyeti'} · ${esc(r.status)}</small><div class="acts">${r.post_id?`<button class="btn sm" data-p="${r.post_id}" onclick="closeSheet();openPostById(this.dataset.p)">Gönderiyi aç</button><button class="btn sm danger" data-p="${r.post_id}" data-r="${r.id}" onclick="admDelPost(this.dataset.p,this.dataset.r)">Gönderiyi sil</button>`:''}${r.target_user_id?`<button class="btn sm danger" data-id="${r.target_user_id}" data-u="${esc(r.target||'')}" onclick="admBan(this.dataset.id,this.dataset.u)">Banla</button>`:''}${r.status!=='resolved'?`<button class="btn sm primary" data-r="${r.id}" onclick="admRepSet(this.dataset.r,'resolved')">Çözüldü</button>`:''}${r.status!=='dismissed'?`<button class="btn sm" data-r="${r.id}" onclick="admRepSet(this.dataset.r,'dismissed')">Reddet</button>`:''}</div></div>`).join('')||`<div class="empty">${ic('flag')}<b>Şikâyet yok</b>Bu filtrede kayıt görünmüyor.</div>`);
}
window.admRepSet=async(id,st)=>{const {error}=await sb.rpc('yg_admin_report_set',{p_id:id,p_status:st});if(error){toastErr(error.message);return}admRender()};
window.admDelPost=async(pid,rid)=>{
  const ok=await askConfirm({title:'Gönderi silinsin mi?',text:'Gönderi, yorumları ve beğenileriyle birlikte kalıcı olarak silinir.',ok:'Sil',danger:true});
  if(!ok){openAdmin(true);return}
  const {error}=await sb.rpc('yg_admin_delete_post',{p_id:pid});
  if(error){toastErr(error.message);openAdmin(true);return}
  await sb.rpc('yg_admin_report_set',{p_id:rid,p_status:'resolved'});
  document.querySelectorAll(`[data-id="${pid}"]`).forEach(n=>{if(n.classList.contains('post')||n.classList.contains('reel-card'))n.remove()});
  toast('Gönderi silindi');openAdmin(true);
};
function admSite(){
  const m=ME.maintenance||{},a=ME.announcement||{};
  $('admBody').innerHTML=`<div class="adm-card"><div class="top"><b>${ic('wrench','sm')} Bakım modu</b><span class="tag ${m.on?'bad':''}">${m.on?'AÇIK':'Kapalı'}</span></div><p class="small">Açıkken yöneticiler dışındaki herkes “Bakımdayız” ekranını görür ve içerik üretemez (sunucu tarafında da engellenir).</p><textarea class="input" id="maintMsg" rows="2" maxlength="200" placeholder="Kullanıcılara gösterilecek mesaj">${esc(m.message||'')}</textarea><div class="acts">${m.on?`<button class="btn primary" onclick="admMaint(false)">Bakımı kapat</button><button class="btn" onclick="admMaint(true,true)">Mesajı güncelle</button>`:`<button class="btn danger" onclick="admMaint(true)">Bakım modunu aç</button>`}</div></div>
  <div class="adm-card"><div class="top"><b>${ic('megaphone','sm')} Duyuru</b></div><p class="small">Akışın en üstünde herkese görünür; kullanıcılar kapatabilir.</p><textarea class="input" id="annText" rows="2" maxlength="240" placeholder="Duyuru metni">${esc(a.text||'')}</textarea><div class="acts"><button class="btn primary" onclick="admAnn(true)">Yayınla</button>${a.text?`<button class="btn" onclick="admAnn(false)">Kaldır</button>`:''}</div></div>`;
}
window.admMaint=async(on,quiet=false)=>{
  const text=$('maintMsg').value;
  if(on&&!quiet&&!ME.maintenance?.on){const ok=await askConfirm({title:'Bakım modu açılsın mı?',text:'Yöneticiler dışında herkes uygulamadan çıkarılır ve yazma işlemleri durur.',ok:'Bakımı aç',danger:true});if(!ok){openAdmin(true);return}}
  const {error}=await sb.rpc('yg_admin_set_maintenance',{p_on:on,p_msg:text});
  if(error){toastErr(error.message);return}
  await refreshMe();applyAnnouncement();toast(on?'Bakım modu açık':'Bakım modu kapatıldı');openAdmin(true);
};
window.admAnn=async on=>{
  const {error}=await sb.rpc('yg_admin_set_announcement',{p_text:on?$('annText').value:''});
  if(error){toastErr(error.message);return}
  await refreshMe();applyAnnouncement();toast(on?'Duyuru yayında':'Duyuru kaldırıldı');admRender();
};

/* ---------- gezinme ---------- */
window.go=id=>{
  document.querySelectorAll('.page').forEach(p=>p.classList.toggle('active',p.id===id));
  document.querySelectorAll('.nav button[data-page],.side-link').forEach(b=>b.classList.toggle('active',b.dataset.page===id));
  document.body.classList.toggle('reels-active',id==='reels');
  if(id==='profile')loadProfile();
  if(id!=='reels')document.querySelectorAll('#reelList video').forEach(v=>v.pause());else setupReelPlayback();
  if(id==='dm'){loadRooms();setDot('.dot-dm',false)}
  if(id==='notifications')loadNotices();
  window.scrollTo(0,0);
};
function subscribe(){
  sb.channel('yerligram-feed')
    .on('postgres_changes',{event:'INSERT',schema:'public',table:'chat_members',filter:'user_id=eq.'+user.id},()=>{setDot('.dot-dm',true);if($('dm').classList.contains('active'))loadRooms()})
    .on('postgres_changes',{event:'*',schema:'public',table:'app_settings'},async()=>{await refreshMe();applyAnnouncement();if(applyGate())watchGate()})
    .on('postgres_changes',{event:'*',schema:'public',table:'posts'},loadFeedSoon)
    .on('postgres_changes',{event:'UPDATE',schema:'public',table:'polls'},({new:n})=>{const q=polls.get(n?.id);if(q&&n.counts){q.counts=n.counts;repaintPoll(q.id)}})
    .on('postgres_changes',{event:'*',schema:'public',table:'stories'},debounce(()=>user&&loadStories(),900))
    .on('postgres_changes',{event:'INSERT',schema:'public',table:'chat_messages'},({new:m})=>{
      if(!m||m.sender_id===user.id)return;
      if(m.room_id===activeRoom||mutedRooms.has(m.room_id))return;
      setDot('.dot-dm',true);toast('Yeni mesajın var');
      if($('dm').classList.contains('active'))loadRooms();
    })
    .on('postgres_changes',{event:'INSERT',schema:'public',table:'notifications',filter:'user_id=eq.'+user.id},({new:n})=>{if(n&&n.kind!=='message'){setDot('.dot-bell',true);if($('notifications').classList.contains('active'))loadNotices()}})
    .subscribe();
}
sb.auth.getSession().then(({data})=>{if(data.session)boot(data.session.user)});
sb.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_IN'&&session&&!user)boot(session.user)});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&user){if(activeRoom)loadMessages(true);refreshBell()}});

/* ---------- bildirim yönlendirme (push tıklaması / bağlantı) ---------- */
function handleNav(href){
  try{
    if(!user){pendingNav=href;return}
    const u=new URL(href,location.href),room=u.searchParams.get('room');let page=u.searchParams.get('page');
    const who=u.searchParams.get('u');if(who){history.replaceState(null,'',u.pathname);openByUsername(who);return}
    if(u.searchParams.has('adminreq')){history.replaceState(null,'',u.pathname);if(ME.owner)openAdmin('team');return}
    const map={'/messages':'dm','/notifications':'notifications','/clips':'reels'};
    if(!page&&map[u.pathname])page=map[u.pathname];
    if(room)openRoomById(room);else if(page&&$(page))go(page);
    if(u.search)history.replaceState(null,'',u.pathname);
  }catch{}
}
navigator.serviceWorker?.addEventListener('message',e=>{if(e.data?.type==='nav')handleNav(e.data.url)});
async function openRoomById(roomId){await openRoom(roomId,null,'Sohbet')
}

/* ============================================================
   WEB PUSH (web + Android Chrome/Edge/Firefox; iPhone'da ana ekrana eklenmiş uygulama)
   ============================================================ */
const pushSupported=()=>'serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window;
const isIOS=/iphone|ipad|ipod/i.test(navigator.userAgent);
/* Android WebView (çoğu "HTML to APK" aracı) web push'u desteklemez; Chrome tabanlı TWA/PWA desteklenir. */
const isWebView=/; wv\)|Version\/[\d.]+ Chrome\/[\d.]+ Mobile Safari/i.test(navigator.userAgent)&&/android/i.test(navigator.userAgent);
const isStandalone=matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
const urlB64=s=>{const p='='.repeat((4-s.length%4)%4),b=(s+p).replace(/-/g,'+').replace(/_/g,'/'),r=atob(b);return Uint8Array.from(r,c=>c.charCodeAt(0))};
const sameKey=(a,b)=>{if(!a||!b||a.byteLength!==b.byteLength)return false;const x=new Uint8Array(a),y=new Uint8Array(b);return x.every((v,i)=>v===y[i])};
async function currentSub(){if(!pushSupported())return null;const reg=await navigator.serviceWorker.ready;return reg.pushManager.getSubscription()}
async function saveSub(sub){
  const j=sub.toJSON();
  await sb.from('push_subscriptions').delete().eq('user_id',user.id).eq('endpoint',j.endpoint);
  const {error}=await sb.from('push_subscriptions').insert({user_id:user.id,endpoint:j.endpoint,subscription:j});
  if(error)throw new Error('Abonelik kaydedilemedi: '+error.message);
}
async function removeSubRow(){const s=await currentSub();if(s&&user)await sb.from('push_subscriptions').delete().eq('user_id',user.id).eq('endpoint',s.endpoint)}
async function enablePush(){
  if(!pushSupported())throw new Error(isIOS&&!isStandalone?'iPhone’da önce Paylaş → “Ana Ekrana Ekle” ile uygulamayı yükle, sonra buradan aç.':'Bu tarayıcı bildirimleri desteklemiyor.');
  const perm=await Notification.requestPermission();
  if(perm!=='granted')throw new Error('Bildirim izni verilmedi. Tarayıcı/site ayarlarından izin ver.');
  const reg=await navigator.serviceWorker.ready;
  const key=urlB64(await getVapidKey());
  let sub=await reg.pushManager.getSubscription();
  if(sub&&!sameKey(sub.options?.applicationServerKey,key.buffer)){await sub.unsubscribe();sub=null}
  if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
  await saveSub(sub);
  try{localStorage.setItem('yerligram-push','on')}catch{}
  return sub;
}
async function disablePush(){
  const s=await currentSub();
  if(s){try{await sb.from('push_subscriptions').delete().eq('user_id',user.id).eq('endpoint',s.endpoint)}catch{}await s.unsubscribe()}
  try{localStorage.setItem('yerligram-push','off')}catch{}
}
async function setupPush(){
  if(!pushSupported()){renderPushCard();return}
  try{if(Notification.permission==='granted'&&localStorage.getItem('yerligram-push')!=='off')await enablePush()}catch(e){console.warn('push',e);toastErr('Bildirim kaydı yapılamadı: '+e.message)}
  renderPushCard();
}
function renderPushCard(){
  const box=$('pushCard');let dismissed=false;try{dismissed=localStorage.getItem('yerligram-push-dismiss')==='1'}catch{}
  if(isWebView){box.innerHTML='';return}
  if(dismissed||(pushSupported()&&Notification.permission!=='default')){box.innerHTML='';return}
  const needInstall=isIOS&&!isStandalone;
  box.innerHTML=`<div class="pushcard"><span class="ico">${ic('bell')}</span><div><b>Bildirimleri aç</b><small>${needInstall?'Önce Paylaş → “Ana Ekrana Ekle” ile uygulamayı yükle.':'Mesaj, beğeni ve yorumlardan anında haberin olsun.'}</small></div>${needInstall?'':`<button class="btn primary sm" onclick="turnOnPush()">Aç</button>`}<button class="icon-btn plain" onclick="dismissPushCard()" aria-label="Kapat">${ic('close')}</button></div>`;
}
window.dismissPushCard=()=>{try{localStorage.setItem('yerligram-push-dismiss','1')}catch{}renderPushCard()};
window.turnOnPush=async()=>{
  try{await enablePush();toast('Bildirimler açıldı');await testPush(true)}catch(e){toastErr(e.message)}
  renderPushCard();if($('sheet').classList.contains('show')&&$('sheetBody').dataset.push)openPushSheet();
};
async function serverTest(){
  const {data:{session}}=await sb.auth.getSession();
  const r=await fetch(`${SUPABASE_URL}/functions/v1/push-dispatch`,{method:'POST',headers:{'Content-Type':'application/json',apikey:SUPABASE_KEY,Authorization:'Bearer '+session.access_token},body:JSON.stringify({action:'test'})});
  const j=await r.json().catch(()=>({}));
  if(!j.ok)throw new Error(j.error||'Sunucu testi başarısız ('+r.status+')');
  return j;
}
/* Gerçek test: sunucu bu hesabın tüm cihazlarına push yollar (yerel bildirim değil). */
async function testPush(quiet=false){
  let j=await serverTest();
  if(!j.attempted){await enablePush();j=await serverTest()}   // sunucuda kayıt yoksa yeniden kaydet
  if(j.sent>0){if(!quiet)toast('Test bildirimi gönderildi — birkaç saniye içinde gelmeli');return j}
  throw new Error(j.errors?.[0]?'Push servisi reddetti: '+j.errors[0]:'Bu cihaza bildirim gönderilemedi. Bildirimi kapatıp tekrar aç.');
}
window.openPushSheet=async()=>{
  const sup=pushSupported(),perm=sup?Notification.permission:'unsupported',sub=sup?await currentSub():null;
  if(isWebView){openSheet(`<h2 class="sheet-title">Bildirim ayarı</h2><p class="sheet-sub">Bu uygulama bir WebView içinde çalışıyor ve Android WebView bildirimleri desteklemiyor. Bildirim için siteyi Chrome’da aç ve “Ana ekrana ekle” ile yükle, ya da APK’yı PWABuilder/Bubblewrap (TWA) ile oluştur.</p><div class="sheet-actions"><button class="btn primary" onclick="closeSheet()">Tamam</button></div>`);return}
  const on=perm==='granted'&&!!sub;
  const text=!sup?(isIOS&&!isStandalone?'iPhone’da bildirim için uygulamayı önce ana ekrana eklemelisin (Paylaş → Ana Ekrana Ekle).':'Bu tarayıcı bildirimleri desteklemiyor.'):perm==='denied'?'Bildirimler tarayıcıda engellenmiş. Adres çubuğundaki kilit simgesinden izin verebilirsin.':on?'Bu cihazda bildirimler açık.':'Bu cihazda bildirimler kapalı.';
  openSheet(`<h2 class="sheet-title">Bildirim ayarı</h2><p class="sheet-sub">${esc(text)}</p><div class="menu">
    ${sup&&!on&&perm!=='denied'?`<button class="menu-item acc" onclick="turnOnPush()"><span class="ico">${ic('bell')}</span><div><b>Bildirimleri aç</b><small>Web ve Android’de çalışır</small></div></button>`:''}
    ${on?`<button class="menu-item" onclick="testPush().catch(e=>toastErr(e.message))"><span class="ico">${ic('send')}</span><div><b>Test bildirimi gönder</b><small>Sunucu üzerinden gerçek push yollar</small></div></button><button class="menu-item red" onclick="disablePush().then(()=>{toast('Bildirimler kapatıldı');openPushSheet()})"><span class="ico">${ic('close')}</span><div><b>Bildirimleri kapat</b><small>Bu cihaz için</small></div></button>`:''}
  </div>`);
  $('sheetBody').dataset.push='1';
};
window.testPush=testPush;window.disablePush=disablePush;

/* ============================================================
   DM: cihazlar arası ECDH + AES-GCM uçtan uca şifreleme
   WebRTC: STUN-only; ICE adayları remote description gelene kadar sıraya alınır.
   ============================================================ */
let activeRoom=null,activePeer=null,activePeerName='',roomChannel=null,callPc=null,localStream=null,activeCallId=null;
let roomAesKey=null,roomFp=null,pendingIce=[],queuedLocalIce=[],localIceReady=false,channelReady=false,pendingOffer=null;
const RTC_CONFIG={iceServers:[{urls:'stun:stun.l.google.com:19302'},{urls:'stun:stun1.l.google.com:19302'}]};
const b64=a=>btoa(String.fromCharCode(...new Uint8Array(a)));
const unb64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
function keyDb(){return new Promise((resolve,reject)=>{const q=indexedDB.open('yerligram-e2ee',1);q.onupgradeneeded=()=>q.result.createObjectStore('keys');q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error)})}
async function keyGet(){const db=await keyDb();return new Promise((resolve,reject)=>{const q=db.transaction('keys').objectStore('keys').get(user.id);q.onsuccess=()=>resolve(q.result||null);q.onerror=()=>reject(q.error)})}
async function keyPut(value){const db=await keyDb();return new Promise((resolve,reject)=>{const q=db.transaction('keys','readwrite').objectStore('keys').put(value,user.id);q.onsuccess=resolve;q.onerror=()=>reject(q.error)})}
async function initE2EE(){
  let pair=await keyGet();
  if(!pair){pair=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},false,['deriveBits']);await keyPut(pair)}
  const pub=await crypto.subtle.exportKey('jwk',pair.publicKey);
  const {error}=await sb.from('chat_user_keys').upsert({user_id:user.id,public_key:pub,updated_at:new Date().toISOString()},{onConflict:'user_id'});
  if(error)throw new Error('Şifreleme anahtarı kaydedilemedi: '+error.message);
}
// Parmak izi: jsonb anahtar sırasını değiştirebildiği için yalnızca sabit alanlar, sabit sırayla hash'lenir.
async function fingerprint(jwk){
  const canon=JSON.stringify({crv:jwk.crv,kty:jwk.kty,x:jwk.x,y:jwk.y});
  const h=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canon));
  return Array.from(new Uint8Array(h)).slice(0,10).map(x=>x.toString(16).padStart(2,'0')).join('').toUpperCase().replace(/(.{4})/g,'$1 ').trim();
}
async function deriveRoomKey(peerId,roomId){
  const pair=await keyGet();
  if(!pair)throw new Error('Bu cihazda şifreleme anahtarı yok. Çıkış yapıp tekrar giriş yap.');
  const {data,error}=await sb.from('chat_user_keys').select('public_key').eq('user_id',peerId).single();
  if(error||!data?.public_key)throw new Error('Karşı taraf henüz güvenli mesajlaşmayı etkinleştirmemiş.');
  const peer=await crypto.subtle.importKey('jwk',data.public_key,{name:'ECDH',namedCurve:'P-256'},false,[]);
  const ownFp=await fingerprint(await crypto.subtle.exportKey('jwk',pair.publicKey));
  const peerFp=await fingerprint(data.public_key);
  const bits=await crypto.subtle.deriveBits({name:'ECDH',public:peer},pair.privateKey,256);
  const material=await crypto.subtle.importKey('raw',bits,'HKDF',false,['deriveKey']);
  const key=await crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:new TextEncoder().encode('YERLIGRAM:'+roomId),info:new TextEncoder().encode('DM E2EE v1')},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  return {key,ownFp,peerFp};
}
const cryptoCache=new Map();
function getRoomCrypto(peerId,roomId){
  if(!cryptoCache.has(roomId)){const p=deriveRoomKey(peerId,roomId);cryptoCache.set(roomId,p);p.catch(()=>cryptoCache.delete(roomId))}
  return cryptoCache.get(roomId);
}
async function encryptText(text,key=roomAesKey){const iv=crypto.getRandomValues(new Uint8Array(12));const data=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(text));return {ciphertext:b64(data),nonce:b64(iv)}}
async function decryptText(row,key=roomAesKey){
  if(row.nonce==='plaintext-v1')return {text:row.ciphertext,legacy:true};
  try{const data=await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(row.nonce)},key,unb64(row.ciphertext));return {text:new TextDecoder().decode(data)}}
  catch{return {text:'Mesaj çözülemedi — anahtar eşleşmiyor',err:true}}
}
/* Mesaj gövdesi: düz metin ya da şifreli JSON {"v":1,"t":metin,"r":yanıt,"m":medya,"p":gönderiId} */
function parsePayload(t){
  if(typeof t==='string'&&t.startsWith('{"v":1')){try{const o=JSON.parse(t);if(o&&o.v===1&&typeof o.t==='string')return {text:o.t,reply:o.r||null,media:o.m||null,post:o.p||null,loc:o.l||null,fwd:!!o.f}}catch{}}
  return {text:t,reply:null,media:null,post:null};
}
function buildBody(o){if(!o.reply&&!o.media&&!o.post&&!o.loc&&!o.fwd)return o.text;return JSON.stringify({v:1,t:o.text,...(o.reply?{r:o.reply}:{}),...(o.media?{m:o.media}:{}),...(o.post?{p:o.post}:{}),...(o.loc?{l:o.loc}:{}),...(o.fwd?{f:1}:{})})}

/* ---------- grup anahtarı: rastgele AES anahtarı her üyeye ECDH ile ayrı sarılır ---------- */
async function pubOf(uid){const {data,error}=await sb.from('chat_user_keys').select('public_key').eq('user_id',uid).single();if(error||!data?.public_key)throw new Error('Bir üye henüz güvenli mesajlaşmayı etkinleştirmemiş.');return data.public_key}
async function kekFor(uid,roomId){
  const pair=await keyGet();if(!pair)throw new Error('Bu cihazda şifreleme anahtarı yok.');
  const peer=await crypto.subtle.importKey('jwk',await pubOf(uid),{name:'ECDH',namedCurve:'P-256'},false,[]);
  const bits=await crypto.subtle.deriveBits({name:'ECDH',public:peer},pair.privateKey,256);
  const material=await crypto.subtle.importKey('raw',bits,'HKDF',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:new TextEncoder().encode('YERLIGRAM-GK:'+roomId),info:new TextEncoder().encode('GROUP KEK v1')},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
async function giveGroupKey(roomId,raw,uids){
  const rows=[];
  for(const uid of uids){const kek=await kekFor(uid,roomId),iv=crypto.getRandomValues(new Uint8Array(12));const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv},kek,raw);rows.push({room_id:roomId,user_id:uid,from_user:user.id,wrapped:b64(ct),nonce:b64(iv)})}
  if(rows.length){const {error}=await sb.from('chat_room_keys').upsert(rows,{onConflict:'room_id,user_id',ignoreDuplicates:true});if(error)throw new Error('Grup anahtarı dağıtılamadı: '+error.message)}
}
async function loadGroupKey(roomId){
  const {data,error}=await sb.from('chat_room_keys').select('from_user,wrapped,nonce').eq('room_id',roomId).eq('user_id',user.id).maybeSingle();
  if(error)throw new Error(error.message);
  if(!data)throw new Error('Grup anahtarın henüz hazır değil. Bir üyenin grubu açıp “Anahtarı üyelere gönder” demesi gerekiyor.');
  const kek=await kekFor(data.from_user,roomId);
  const raw=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(data.nonce)},kek,unb64(data.wrapped)));
  const key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
  return {key,raw,ownFp:await fingerprint(await pubOf(user.id)),peerFp:null};
}
function getGroupCrypto(roomId){
  if(!cryptoCache.has(roomId)){const p=loadGroupKey(roomId);cryptoCache.set(roomId,p);p.catch(()=>cryptoCache.delete(roomId))}
  return cryptoCache.get(roomId);
}
const roomCrypto=(type,peerId,roomId)=>type==='group'?getGroupCrypto(roomId):getRoomCrypto(peerId,roomId);

/* ---------- "benden sil" için gizlenen mesajlar ---------- */
const hiddenSet=new Set();let hiddenRemoteOk=true;
const hidKey=()=>'yerligram-hidden-'+user.id;
async function loadHidden(){
  try{JSON.parse(localStorage.getItem(hidKey())||'[]').forEach(x=>hiddenSet.add(x))}catch{}
  try{const {data,error}=await sb.from('chat_hidden_messages').select('message_id').eq('user_id',user.id);if(error)hiddenRemoteOk=false;else(data||[]).forEach(r=>hiddenSet.add(r.message_id))}catch{hiddenRemoteOk=false}
}
function saveHiddenLocal(){try{localStorage.setItem(hidKey(),JSON.stringify([...hiddenSet].slice(-3000)))}catch{}}

/* ---------- sohbet listesi ---------- */
window.searchDmUsers=async()=>{
  const q=$('dmSearch').value.trim().replace(/[,%()]/g,'');
  if(q.length<2){$('dmSearchResults').innerHTML='';return}
  const {data,error}=await sb.rpc('search_profiles',{p_query:q,p_limit:15});
  if(error){$('dmSearchResults').innerHTML=`<div class="empty">${esc(error.message)}</div>`;return}
  const rows=(data||[]).filter(x=>x.id!==user.id);
  $('dmSearchResults').innerHTML=rows.length?`<div class="sub-title">Kullanıcılar</div>`+rows.map(x=>`<div class="userrow"><button data-id="${x.id}" onclick="openUser(this.dataset.id)" style="display:flex;align-items:center;gap:12px;flex:1;min-width:0;text-align:left">${avatar(x.username,48)}<span class="who"><b>@${esc(x.username)}</b><small>${esc(x.display_name||'')}</small></span></button><button class="btn sm primary" data-id="${x.id}" data-u="${esc(x.username)}" onclick="openDirect(this.dataset.id,this.dataset.u)">${ic('chat','sm')}Mesaj</button></div>`).join(''):`<div class="empty">${ic('search')}<b>Kullanıcı bulunamadı</b></div>`;
};
async function ensureDirectRoom(peerId){
  const {data:mine,error}=await sb.from('chat_members').select('room_id,chat_rooms(room_type)').eq('user_id',user.id);
  if(error)throw error;
  const ids=(mine||[]).filter(m=>m.chat_rooms?.room_type!=='group').map(m=>m.room_id);
  if(ids.length){
    const {data:all}=await sb.from('chat_members').select('room_id,user_id').in('room_id',ids);
    const byRoom={};for(const r of all||[])(byRoom[r.room_id]??=[]).push(r.user_id);
    const found=Object.keys(byRoom).find(k=>byRoom[k].length===2&&byRoom[k].includes(peerId));
    if(found)return found;
  }
  const {data:r,error:e2}=await sb.rpc('create_direct_room',{p_peer_id:peerId});
  if(e2)throw e2;return r;
}
window.openDirect=async(peerId,username)=>{
  if(peerId===user.id){toastErr('Kendinle özel sohbet başlatamazsın.');return}
  const {data:blockedCheck,error:blockErr}=await sb.from('user_blocks').select('target_user_id').eq('blocker_id',user.id).eq('target_user_id',peerId).maybeSingle();
  if(blockErr){toastErr('Engelleme durumu kontrol edilemedi: '+blockErr.message);return}
  if(blockedCheck){toastErr('Engellediğin kullanıcıya mesaj gönderemezsin.');return}
  try{const roomId=await ensureDirectRoom(peerId);await openRoom(roomId,peerId,username)}catch(e){toastErr('Sohbet açılamadı: '+e.message)}
};
const pinKey=()=>'yerligram-pins-'+user.id;
const nameColor=n=>`hsl(${hashStr(n)%360} 62% 42%)`;
function previewOf(p){return p.loc?'📍 Konum':p.media?({image:'📷 Fotoğraf',video:'🎥 Video',audio:'🎤 Sesli mesaj',file:'📄 Belge'}[p.media.k]||'Medya')+(p.text?' · '+p.text:''):p.post?'📎 Gönderi':p.text}
window.loadRooms=async()=>{
  if(!user)return;
  const {data,error}=await sb.from('chat_members').select('room_id,last_read_at,chat_rooms(id,room_type,title,created_at)').eq('user_id',user.id).order('joined_at',{ascending:false});
  if(error){$('roomList').innerHTML=`<div class="empty">${ic('alert')}<b>Sohbetler yüklenemedi</b>${esc(error.message)}</div>`;return}
  const rooms=data||[];
  await loadReads().catch(()=>{});loadNotes();
  if(!rooms.length){$('roomList').innerHTML=`<div class="empty">${ic('chat')}<b>Henüz sohbet yok</b>Yukarıdan bir kullanıcı arayıp mesajlaşmaya başla ya da yeni grup kur.</div>`;return}
  const ids=rooms.map(r=>r.room_id);
  const {data:all}=await sb.from('chat_members').select('room_id,user_id').in('room_id',ids);
  const peerOf={};for(const r of all||[])if(r.user_id!==user.id)peerOf[r.room_id]=r.user_id;
  const uids=[...new Set((all||[]).map(r=>r.user_id))];
  const {data:ps}=uids.length?await sb.from('profiles').select('id,username,display_name').in('id',uids):{data:[]};
  const pmap=Object.fromEntries((ps||[]).map(p=>[p.id,p]));
  const pins=pinSet;
  const items=await Promise.all(rooms.map(async r=>{
    const group=r.chat_rooms?.room_type==='group',peerId=group?null:peerOf[r.room_id];
    const it={roomId:r.room_id,group,peerId,name:group?(r.chat_rooms?.title||'Grup'):(pmap[peerId]?.username||'Özel sohbet'),last:null,preview:null,mine:false,deleted:false,unread:0,pin:pins.has(r.room_id),who:''};
    try{
      const {data:ms}=await sb.from('chat_messages').select('id,sender_id,ciphertext,nonce,created_at,deleted_at,expires_at').eq('room_id',r.room_id).order('created_at',{ascending:false}).limit(10);
      const vis=(ms||[]).filter(x=>!hiddenSet.has(x.id)&&!isExpired(x));
      const m=vis[0];
      it.unread=vis.filter(x=>x.sender_id!==user.id&&!x.deleted_at&&(!lastSeenMark(r.room_id,r.last_read_at)||new Date(x.created_at)>new Date(lastSeenMark(r.room_id,r.last_read_at)))).length;
      if(m){
        it.last=m.created_at;it.mine=m.sender_id===user.id;
        if(group&&!it.mine)it.who=(pmap[m.sender_id]?.username||'')+': ';
        if(m.deleted_at)it.deleted=true;
        else try{const c=await roomCrypto(group?'group':'direct',peerId,r.room_id);it.preview=previewOf(parsePayload((await decryptText(m,c.key)).text))}catch(e){it.preview=group?'Anahtar bekleniyor…':'Şifreli mesaj'}
      }
    }catch{}
    if(lockedRooms.has(r.room_id)){it.preview='🔒 Kilitli sohbet';it.who='';it.deleted=false;it.mine=false}
    return it;
  }));
  items.sort((a,b)=>(b.pin-a.pin)||(new Date(b.last||0)-new Date(a.last||0)));
  const bucket=i=>i.peerId&&restrictedSet.has(i.peerId)?'r':archivedRooms.has(i.roomId)?'a':'';
  const nArch=items.filter(i=>bucket(i)==='a').length,nRes=items.filter(i=>bucket(i)==='r').length;
  if((showArchived==='a'&&!nArch)||(showArchived==='r'&&!nRes))showArchived='';
  const arow=(k,icon,label,n)=>n?`<button class="arch-row" onclick="toggleArchivedList('${k}')">${ic(icon,'sm')}<span>${label}</span><b>${n}</b></button>`:'';
  const head=showArchived?`<button class="arch-row" onclick="toggleArchivedList('')">${ic('back','sm')}<span>Tüm sohbetlere dön</span></button>`:arow('a','archive','Arşivlenmiş',nArch)+arow('r','shield','Kısıtlananlar',nRes);
  $('roomList').innerHTML=head+items.filter(i=>bucket(i)===showArchived).map(it=>`<button class="room" data-r="${it.roomId}" data-p="${it.peerId||''}" data-u="${esc(it.name)}" onclick="openRoom(this.dataset.r,this.dataset.p||null,this.dataset.u)"><span class="rav">${avatar(it.name,56)}${it.group?`<span class="gbadge">${ic('users','sm')}</span>`:''}</span><div class="mid"><div class="top"><b>${it.pin?ic('pin','sm pinic'):''}${esc(it.name)}${mutedRooms.has(it.roomId)?ic('belloff','sm muteic'):''}</b>${it.last?`<time>${listTime(it.last)}</time>`:''}</div><div class="prev">${ic(it.deleted?'ban':'lock')}<span>${it.deleted?'Bu mesaj silindi':it.preview?(it.mine?'Sen: ':esc(it.who))+esc(it.preview.slice(0,80)):'Sohbeti başlat'}</span>${it.unread?`<span class="unread">${it.unread>9?'9+':it.unread}</span>`:''}</div></div></button>`).join('');
};

/* ---------- sohbet ekranı ---------- */
const EMOJIS=['😀','😂','🥹','😍','🥰','😎','🤔','😭','😅','🙏','👍','👏','🔥','❤️','✨','🎉','😴','🤝','💪','🙌','😢','😡','🤗','💯'];
$('emojiBar').innerHTML=EMOJIS.map(e=>`<button type="button" onclick="insertEmoji('${e}')">${e}</button>`).join('');
window.toggleEmoji=()=>{const open=$('emojiBar').classList.toggle('hidden')===false;$('emojiToggle').classList.toggle('on',open)};
window.insertEmoji=emoji=>{const input=$('messageInput');const a=input.selectionStart??input.value.length,b=input.selectionEnd??input.value.length;input.value=input.value.slice(0,a)+emoji+input.value.slice(b);input.focus();input.setSelectionRange(a+emoji.length,a+emoji.length);syncComposer()};
function syncComposer(){const t=$('messageInput');t.style.height='auto';t.style.height=Math.min(t.scrollHeight,124)+'px';const has=!!t.value.trim();$('sendBtn').disabled=!has||!roomAesKey;$('sendBtn').classList.toggle('hidden',!has);$('micMsgBtn').classList.toggle('hidden',has);$('attachBtn').classList.toggle('hidden',!!editing)}
let lastTypingSent=0;
$('messageInput').addEventListener('input',()=>{syncComposer();const now=Date.now();if(channelReady&&roomChannel&&!quietPeer()&&now-lastTypingSent>2200&&$('messageInput').value){lastTypingSent=now;roomChannel.send({type:'broadcast',event:'typing',payload:{from:user.id}}).catch(()=>{})}});
$('messageInput').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&matchMedia('(pointer:fine)').matches){e.preventDefault();sendMessage()}});

let statusErr=null,peerTyping=false,peerOnline=false,typingT=null,peerSeen=null;
const quietPeer=()=>activeType==='direct'&&restrictedSet.has(activePeer);
function renderStatus(){
  const el=$('chatStatus');
  el.className='';
  if(statusErr){el.className='warn';el.innerHTML=ic('alert')+esc(statusErr)}
  else if(peerTyping){el.className='typing';el.innerHTML=(isGroup()&&typeof peerTyping==='string'?'@'+esc(peerTyping)+' ':'')+'yazıyor…'}
  else if(isGroup()){el.className=peerOnline?'ok':'';el.innerHTML=`${memberInfo.size} üye${peerOnline?' · '+peerOnline+' çevrimiçi':''}`}
  else if(peerOnline){el.className='ok';el.innerHTML='çevrimiçi'}
  else if(peerSeen){const t=new Date(peerSeen);el.innerHTML='son görülme '+(t.toDateString()===new Date().toDateString()?t.toLocaleTimeString('tr-TR',{hour:'2-digit',minute:'2-digit'}):listTime(peerSeen))}
  else el.innerHTML=ic('lock')+(activeDisappear?'Şifreli':'Uçtan uca şifreli');
  if(activeDisappear&&!statusErr&&!peerTyping)el.insertAdjacentHTML('beforeend',`<span class="dis-chip">${ic('timer')}${DIS_SHORT[activeDisappear]||''}</span>`);
  $('chatAvBtn').classList.toggle('online',!!peerOnline&&!isGroup());
}

let activeType='direct',memberInfo=new Map(),lastRows=[],reactMap=new Map(),editing=null,lastMarked=0;
const mediaCache=new Map();
function clearMediaCache(){for(const p of mediaCache.values())p.then(u=>URL.revokeObjectURL(u)).catch(()=>{});mediaCache.clear()}
const isGroup=()=>activeType==='group';
async function loadMembers(roomId){
  const {data:members,error}=await sb.from('chat_members').select('user_id,role,last_read_at').eq('room_id',roomId);
  if(error)throw error;
  const ids=(members||[]).map(m=>m.user_id);
  const {data:ps}=ids.length?await sb.from('profiles').select('id,username,display_name').in('id',ids):{data:[]};
  const pm=Object.fromEntries((ps||[]).map(p=>[p.id,p]));
  memberInfo=new Map((members||[]).map(m=>[m.user_id,{...m,username:pm[m.user_id]?.username||'kullanıcı',display:pm[m.user_id]?.display_name||''}]));
}
function paintHeader(){
  $('chatTitle').textContent=isGroup()?activePeerName:'@'+activePeerName;
  $('chatAva').innerHTML=avatar(activePeerName,44);
  $('callA').classList.toggle('hidden',isGroup());$('callV').classList.toggle('hidden',isGroup());
  $('chatAvBtn').classList.toggle('grp',isGroup());
}
window.openRoom=async(roomId,peerId=null,username='Sohbet')=>{
  if(!await passLock(roomId))return;
  activeRoom=roomId;statusErr=null;peerTyping=false;peerOnline=false;lastSig='';lastRows=[];msgLimit=150;activeDisappear=null;clearReply();cancelEdit();clearMediaCache();lastMarked=0;
  setDot('.dot-dm',false);
  let room;
  try{
    const {data,error}=await sb.from('chat_rooms').select('id,room_type,title,created_by,disappear_after').eq('id',roomId).maybeSingle();
    if(error||!data)throw error||new Error('Sohbet bulunamadı.');
    room=data;await loadMembers(roomId);
  }catch(e){toastErr(e.message);activeRoom=null;return}
  activeType=room.room_type==='group'?'group':'direct';activeDisappear=room.disappear_after||null;
  if(isGroup()){activePeer=null;activePeerName=room.title||'Grup'}
  else{
    activePeer=peerId||[...memberInfo.keys()].find(x=>x!==user.id)||null;
    if(!activePeer){toastErr('Sohbet karşı tarafı bulunamadı.');activeRoom=null;return}
    activePeerName=memberInfo.get(activePeer)?.username||username;
  }
  paintHeader();peerSeen=null;
  if(!isGroup()&&!mySet.hide_last_seen){const {data:pr}=await sb.from('presence').select('last_seen').eq('user_id',activePeer).maybeSingle();peerSeen=pr?.last_seen||null}
  $('chatMessages').innerHTML='';$('messageInput').value='';$('emojiBar').classList.add('hidden');$('emojiToggle').classList.remove('on');
  $('chatPanel').classList.remove('hidden');document.body.classList.add('chat-open');
  try{
    const c=await roomCrypto(activeType,activePeer,roomId);roomAesKey=c.key;roomFp={own:c.ownFp,peer:c.peerFp,raw:c.raw};
  }catch(e){roomAesKey=null;roomFp=null;statusErr=e.message;toastErr(e.message)}
  renderStatus();syncComposer();
  await loadMessages(true);
  if(roomChannel)await sb.removeChannel(roomChannel);
  channelReady=false;
  const reloadRx=debounce(()=>loadMessages(true),250);
  roomChannel=sb.channel('room-'+roomId,{config:{broadcast:{self:false},presence:{key:user.id}}})
    .on('postgres_changes',{event:'INSERT',schema:'public',table:'chat_messages',filter:'room_id=eq.'+roomId},()=>loadMessages())
    .on('postgres_changes',{event:'UPDATE',schema:'public',table:'chat_messages',filter:'room_id=eq.'+roomId},()=>loadMessages(true))
    .on('postgres_changes',{event:'*',schema:'public',table:'chat_reactions'},()=>{if(activeRoom===roomId)reloadRx()})
    .on('postgres_changes',{event:'UPDATE',schema:'public',table:'chat_members',filter:'room_id=eq.'+roomId},({new:n})=>{const m=memberInfo.get(n?.user_id);if(m){m.last_read_at=n.last_read_at;if(lastRows.length)renderMessages(lastRows,false)}})
    .on('postgres_changes',{event:'UPDATE',schema:'public',table:'chat_rooms',filter:'id=eq.'+roomId},({new:n})=>{if(activeRoom===roomId&&n){activeDisappear=n.disappear_after||null;renderStatus()}})
    .on('broadcast',{event:'rtc-signal'},({payload})=>handleSignal(payload))
    .on('broadcast',{event:'typing'},({payload})=>{if(payload?.from===user.id)return;peerTyping=memberInfo.get(payload?.from)?.username||true;renderStatus();clearTimeout(typingT);typingT=setTimeout(()=>{peerTyping=false;renderStatus()},3500)})
    .on('presence',{event:'sync'},()=>{const st=roomChannel?.presenceState?.()||{};peerOnline=mySet.hide_last_seen?0:isGroup()?Object.keys(st).filter(k=>k!==user.id).length:!!st[activePeer];renderStatus()});
  await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error('Gerçek zamanlı kanal zaman aşımına uğradı.')),12000);
    roomChannel.subscribe(async status=>{
      if(status==='SUBSCRIBED'){channelReady=true;clearTimeout(timer);try{if(!mySet.hide_last_seen&&!quietPeer())await roomChannel.track({at:Date.now()})}catch{}resolve()}
      else if(status==='CHANNEL_ERROR'||status==='TIMED_OUT'){clearTimeout(timer);reject(new Error('Gerçek zamanlı kanal açılamadı: '+status))}
    });
  }).catch(e=>toastErr(e.message));
  if(matchMedia('(pointer:fine)').matches)$('messageInput').focus();
};
window.openChatPeer=()=>{if(isGroup())groupInfo();else openUser(activePeer)};
window.backToRooms=async()=>{
  $('chatPanel').classList.add('hidden');document.body.classList.remove('chat-open');
  unlockedRooms.delete(activeRoom);activeRoom=null;clearReply();cancelEdit();cancelVoice();clearMediaCache();lastRows=[];
  if(roomChannel&&!callPc){const ch=roomChannel;roomChannel=null;channelReady=false;peerOnline=false;try{await sb.removeChannel(ch)}catch{}}
  loadRooms();
};
window.togglePin=async()=>{
  const room=activeRoom,on=pinSet.has(room);closeSheet();
  const {error}=on?await sb.from('chat_pins').delete().eq('user_id',user.id).eq('room_id',room):await sb.from('chat_pins').insert({user_id:user.id,room_id:room});
  if(error){toastErr(error.message);return}
  if(on)pinSet.delete(room);else pinSet.add(room);toast(on?'Sabitleme kaldırıldı':'Sohbet sabitlendi');
};
window.chatMenu=()=>{
  const pinned=pinSet.has(activeRoom),muted=mutedRooms.has(activeRoom);
  if(isGroup()){
    openSheet(`<h2 class="sheet-title">${esc(activePeerName)}</h2><div class="menu">
      <button class="menu-item" onclick="groupInfo()"><span class="ico">${ic('users')}</span><div><b>Grup bilgisi ve üyeler</b><small>${memberInfo.size} üye</small></div></button>
    <button class="menu-item" onclick="openStarred(activeRoom)"><span class="ico">${ic('star')}</span><div><b>Yıldızlı mesajlar</b></div></button>
    <button class="menu-item" onclick="toggleChatArchive()"><span class="ico">${ic('archive')}</span><div><b>${archivedRooms.has(activeRoom)?'Arşivden çıkar':'Sohbeti arşivle'}</b></div></button>
    <button class="menu-item" onclick="toggleLock()"><span class="ico">${ic('lock')}</span><div><b>${lockedRooms.has(activeRoom)?'Kilidi kaldır':'Sohbeti kilitle'}</b><small>Açmak için şifre ya da PIN ister</small></div></button>
    <button class="menu-item" onclick="chatSearch()"><span class="ico">${ic('search')}</span><div><b>Sohbette ara</b><small>Mesajlarda kelime bul</small></div></button>
    <button class="menu-item" onclick="disappearSheet()"><span class="ico">${ic('timer')}</span><div><b>Kaybolan mesajlar</b><small>${activeDisappear?DIS[activeDisappear]+' sonra silinir':'Kapalı'}</small></div></button>
    <button class="menu-item" onclick="toggleMute()"><span class="ico">${ic(muted?'bell':'belloff')}</span><div><b>${muted?'Sessizden çıkar':'Sohbeti sessize al'}</b><small>${muted?'Bildirimler yeniden gelsin':'Bu sohbetten bildirim gelmesin'}</small></div></button>
      <button class="menu-item" onclick="togglePin()"><span class="ico">${ic('pin')}</span><div><b>${pinned?'Sabitlemeyi kaldır':'Sohbeti sabitle'}</b><small>Listenin en üstünde tutar</small></div></button>
      <button class="menu-item" onclick="showSecurity()"><span class="ico">${ic('lock')}</span><div><b>Şifreleme</b><small>Grup anahtarı nasıl korunuyor?</small></div></button>
      <button class="menu-item red" onclick="clearChat()"><span class="ico">${ic('trash')}</span><div><b>Sohbeti temizle</b><small>Tüm mesajlar yalnızca senin ekranından silinir</small></div></button>
      <button class="menu-item red" onclick="leaveGroupAsk()"><span class="ico">${ic('logout')}</span><div><b>Gruptan ayrıl</b><small>Mesajları artık göremezsin</small></div></button></div>`);return;
  }
  openSheet(`<h2 class="sheet-title">@${esc(activePeerName)}</h2><div class="menu">
    <button class="menu-item" onclick="closeSheet();openChatPeer()"><span class="ico">${ic('user')}</span><div><b>Profili gör</b><small>Gönderiler ve takip</small></div></button>
    <button class="menu-item" onclick="openStarred(activeRoom)"><span class="ico">${ic('star')}</span><div><b>Yıldızlı mesajlar</b></div></button>
    <button class="menu-item" onclick="toggleChatArchive()"><span class="ico">${ic('archive')}</span><div><b>${archivedRooms.has(activeRoom)?'Arşivden çıkar':'Sohbeti arşivle'}</b></div></button>
    <button class="menu-item" onclick="toggleLock()"><span class="ico">${ic('lock')}</span><div><b>${lockedRooms.has(activeRoom)?'Kilidi kaldır':'Sohbeti kilitle'}</b><small>Açmak için şifre ya da PIN ister</small></div></button>
    <button class="menu-item" onclick="chatSearch()"><span class="ico">${ic('search')}</span><div><b>Sohbette ara</b><small>Mesajlarda kelime bul</small></div></button>
    <button class="menu-item" onclick="disappearSheet()"><span class="ico">${ic('timer')}</span><div><b>Kaybolan mesajlar</b><small>${activeDisappear?DIS[activeDisappear]+' sonra silinir':'Kapalı'}</small></div></button>
    <button class="menu-item" onclick="toggleMute()"><span class="ico">${ic(muted?'bell':'belloff')}</span><div><b>${muted?'Sessizden çıkar':'Sohbeti sessize al'}</b><small>${muted?'Bildirimler yeniden gelsin':'Bu sohbetten bildirim gelmesin'}</small></div></button>
    <button class="menu-item" onclick="togglePin()"><span class="ico">${ic('pin')}</span><div><b>${pinned?'Sabitlemeyi kaldır':'Sohbeti sabitle'}</b><small>Listenin en üstünde tutar</small></div></button>
    <button class="menu-item" onclick="showSecurity()"><span class="ico">${ic('lock')}</span><div><b>Şifreleme ve güvenlik kodu</b><small>Parmak izlerini karşılaştır</small></div></button>
    <button class="menu-item red" onclick="clearChat()"><span class="ico">${ic('trash')}</span><div><b>Sohbeti temizle</b><small>Tüm mesajlar yalnızca senin ekranından silinir</small></div></button>
    <button class="menu-item red" onclick="userSafetyMenu('${activePeer}')"><span class="ico">${ic('shield')}</span><div><b>Engelle / şikâyet et</b><small>Güvenlik işlemleri</small></div></button>
  </div>`);
};
window.showSecurity=()=>{
  if(!roomFp){openSheet(`<h2 class="sheet-title">Şifreleme kurulamadı</h2><p class="sheet-sub">Bu sohbet için anahtar hazır değil.</p>`);return}
  if(isGroup()){openSheet(`<h2 class="sheet-title">Grup şifrelemesi</h2><p class="sheet-sub">Gruba özel rastgele bir anahtar üretilir ve her üyeye yalnızca onun cihazında açılabilecek şekilde ayrı ayrı şifrelenip verilir. Sunucu mesajları ve medyayı okuyamaz. Mesaj sonradan eklenen üyeler için geçmiş mesajlar da okunabilir.</p><div class="fp"><small>Senin kodun</small>${esc(roomFp.own)}</div><div class="sheet-actions"><button class="btn primary" onclick="closeSheet()">Tamam</button></div>`);return}
  openSheet(`<h2 class="sheet-title">Güvenlik kodu</h2><p class="sheet-sub">Mesajlar bu cihazda şifrelenir; sunucu içeriği okuyamaz. Aşağıdaki kodları karşı tarafla <b>başka bir kanaldan</b> (yüz yüze, telefonla) karşılaştır. Aynıysa araya kimse girmemiştir.</p>
    <div class="fp"><small>Senin kodun</small>${esc(roomFp.own)}</div>
    <div class="fp"><small>@${esc(activePeerName)} kodu</small>${esc(roomFp.peer)}</div>
    <p class="small">Karşı tarafın ekranında bu iki kod yer değiştirmiş olarak görünmelidir.</p>
    <div class="sheet-actions"><button class="btn primary" onclick="closeSheet()">Tamam</button></div>`);
};

/* ---------- mesajlar: yükle / çiz ---------- */
let lastSig='',msgStore=new Map(),replyTo=null;
async function markRead(rows){
  if(!activeRoom||document.visibilityState!=='visible')return;
  const inc=rows.filter(m=>m.sender_id!==user.id&&!m.deleted).map(m=>+new Date(m.created_at));
  const latest=inc.length?Math.max(...inc):0;
  if(!latest||latest<=lastMarked)return;lastMarked=latest;
  const me=memberInfo.get(user.id);if(me)me.last_read_at=new Date().toISOString();
  sb.rpc('yg_mark_read',{p_room:activeRoom}).then(()=>{},()=>{});
}
async function loadMessages(force=false){
  if(!activeRoom)return;
  const room=activeRoom;
  const [mq,rq]=await Promise.all([
    sb.from('chat_messages').select('id,sender_id,ciphertext,nonce,created_at,edited_at,deleted_at,media_path,expires_at,view_once').eq('room_id',room).order('created_at',{ascending:false}).limit(msgLimit),
    sb.from('chat_reactions').select('message_id,user_id,emoji').eq('room_id',room).limit(3000)]);
  if(room!==activeRoom)return;
  const {data,error}=mq;
  if(error){$('chatMessages').innerHTML=`<div class="empty">${ic('alert')}${esc(error.message)}</div>`;return}
  reactMap=new Map();for(const r of rq.data||[]){if(!reactMap.has(r.message_id))reactMap.set(r.message_id,[]);reactMap.get(r.message_id).push(r)}
  const list=(data||[]).reverse().filter(m=>!hiddenSet.has(m.id)&&!isExpired(m));
  const sig=list.map(m=>m.id+(m.deleted_at?'x':'')+(m.edited_at||'')).join(',')+'|'+(roomAesKey?1:0)+'|'+(rq.data||[]).map(r=>r.message_id+r.user_id+r.emoji).join(',');
  if(!force&&sig===lastSig)return;lastSig=sig;
  const rows=[];
  for(const m of list){
    if(m.deleted_at){rows.push({...m,deleted:true,text:''});continue}
    const d=roomAesKey?await decryptText(m):{text:'Şifreleme anahtarı bulunamadı',err:true};
    const pp=d.err?{text:d.text,reply:null,media:null,post:null}:parsePayload(d.text);
    rows.push({...m,...d,text:pp.text,reply:pp.reply,media:pp.media,post:pp.post,loc:pp.loc,fwd:pp.fwd});
  }
  await loadOnce(rows);if(room!==activeRoom)return;
  lastRows=rows;renderMessages(rows,force);markRead(rows);
}
const EMOJI_ONLY=/^(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|\u200d|\ufe0f|\s){1,12}$/u;
const fmtDur=s=>`${Math.floor(s/60)}:${String(Math.floor(s%60)).padStart(2,'0')}`;
function renderMessages(rows,forceScroll){
  const box=$('chatMessages');
  const near=box.scrollHeight-box.scrollTop-box.clientHeight<140;
  msgStore=new Map();
  const others=[...memberInfo.values()].filter(m=>m.user_id!==user.id);
  const seen=m=>!mySet.hide_read&&others.length>0&&others.every(o=>o.last_read_at&&new Date(o.last_read_at)>=new Date(m.created_at));
  let html=`<div class="enc-note">${ic('lock')}${isGroup()?'Grup mesajları uçtan uca şifrelidir. Sadece üyeler okuyabilir.':'Mesajlar uçtan uca şifrelidir. Sadece siz ve karşı taraf okuyabilir.'}</div>`;
  let lastDayKey='';
  rows.forEach((m,i)=>{
    const d=new Date(m.created_at),dk=d.toDateString();
    if(dk!==lastDayKey){html+=`<div class="day">${dayLabel(d)}</div>`;lastDayKey=dk}
    const own=m.sender_id===user.id;
    msgStore.set(m.id,{id:m.id,own,text:m.text,deleted:!!m.deleted,reply:m.reply,media:m.media,post:m.post,loc:m.loc,mediaPath:m.media_path,once:!!m.view_once,sender:m.sender_id});
    const prev=rows[i-1],next=rows[i+1];
    const link=(a,b)=>a&&b&&a.sender_id===b.sender_id&&new Date(a.created_at).toDateString()===new Date(b.created_at).toDateString()&&Math.abs(new Date(b.created_at)-new Date(a.created_at))<5*60e3;
    const cls=['b',own?'out':'in'];
    if(link(prev,m))cls.push('pv');if(link(m,next))cls.push('nx');
    const t=d.toLocaleTimeString('tr-TR',{hour:'2-digit',minute:'2-digit'});
    if(m.deleted){
      html+=`<div class="${cls.join(' ')} del" data-id="${m.id}" onclick="msgMenu(this.dataset.id)">${ic('ban')}${own?'Bu mesajı sildin':'Bu mesaj silindi'}</div>`;return;
    }
    if(m.err)cls.push('err');
    const big=!m.err&&!m.reply&&!m.media&&!m.post&&!m.loc&&!m.fwd&&EMOJI_ONLY.test(m.text)&&m.text.trim().length<=12;
    if(big)cls.push('big');
    if(m.media)cls.push('hasmedia');
    const sname=isGroup()&&!own&&!link(prev,m)?`<span class="sname" style="color:${nameColor(memberInfo.get(m.sender_id)?.username||'?')}">@${esc(memberInfo.get(m.sender_id)?.username||'ayrılmış üye')}</span>`:'';
    const quote=m.reply?`<span class="quote"><b>${esc(m.reply.n||'')}</b>${esc((m.reply.t||'').slice(0,140))}</span>`:'';
    const fwd=m.fwd?`<span class="fwd">${ic('share','sm')}İletildi</span>`:'';
    const loc=m.loc?`<a class="postcard" href="https://www.google.com/maps?q=${+m.loc.a},${+m.loc.o}" target="_blank" rel="noopener" onclick="event.stopPropagation()">${ic('pin')}<span>Konumu haritada aç</span></a>`:'';
    const media=m.view_once?onceHtml(m,own):m.media?m.media.k==='file'?`<button class="postcard" onclick="event.stopPropagation();saveMedia('${m.id}')">${ic('clip')}<span class="fname2">${esc(m.media.n||'Belge')}<small>${(m.media.s/1024/1024).toFixed(2)} MB · indir</small></span></button>`:`<div class="mmwrap k-${esc(m.media.k)}" data-mid="${m.id}"${m.media.w&&m.media.h?` style="aspect-ratio:${+m.media.w}/${+m.media.h}"`:''}><span class="mm-load">${ic('lock','sm')}Çözülüyor…</span></div>`:'';
    const post=m.post?`<button class="postcard" data-p="${esc(m.post)}" onclick="event.stopPropagation();openPostById(this.dataset.p)">${ic('image')}<span>Gönderiyi aç</span></button>`:'';
    const rx=reactMap.get(m.id);let rxh='';
    if(rx?.length){const g={};for(const r of rx)(g[r.emoji]??=[]).push(r.user_id);rxh=`<span class="rx">${Object.entries(g).map(([e,u])=>`<button class="${u.includes(user.id)?'me':''}" data-m="${m.id}" data-e="${e}" onclick="event.stopPropagation();reactMsg(this.dataset.m,this.dataset.e)">${e}${u.length>1?` <i>${u.length}</i>`:''}</button>`).join('')}</span>`}
    const tick=own?`<span class="ticks ${seen(m)?'seen':''}">${ic('tick','tick')}${seen(m)?ic('tick','tick two'):''}</span>`:'';
    html+=`<div class="${cls.join(' ')}${rxh?' hasrx':''}" data-id="${m.id}" onclick="msgMenu(this.dataset.id)">${sname}${m.legacy?'<small style="opacity:.7">Eski şifresiz mesaj</small><br>':''}${fwd}${quote}${media}${post}${loc}${m.text&&!m.loc?esc(m.text):''}<span class="t">${m.edited_at?'<i class="ed">düzenlendi</i>':''}${starred.has(m.id)?ic('star','tm fill'):''}${m.expires_at?ic('timer','tm'):''}${t}${tick}</span>${rxh}</div>`;
  });
  if(!rows.length)html+=`<div class="empty" style="margin:auto 0;border:0">${ic('chat')}<b>Henüz mesaj yok</b>İlk mesajı sen yaz — 👋</div>`;
  box.innerHTML=html;
  if(forceScroll||near)box.scrollTop=box.scrollHeight;
  hydrateMedia();
}

/* ---------- şifreli medya ---------- */
async function decryptMedia(st,key){
  const {data,error}=await sb.storage.from(BUCKET).download(st.mediaPath);
  if(error||!data)throw new Error(error?.message||'indirilemedi');
  const buf=new Uint8Array(await data.arrayBuffer());
  const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:buf.slice(0,12)},key,buf.slice(12));
  return URL.createObjectURL(new Blob([plain],{type:st.media.mt||'application/octet-stream'}));
}
function hydrateMedia(){
  const key=roomAesKey;
  document.querySelectorAll('#chatMessages .mmwrap').forEach(el=>{
    const id=el.dataset.mid,st=msgStore.get(id);if(!st?.media||!st.mediaPath||!key)return;
    let p=mediaCache.get(id);
    if(!p){p=decryptMedia(st,key);mediaCache.set(id,p);p.catch(()=>mediaCache.delete(id))}
    p.then(url=>{
      if(!el.isConnected)return;const k=st.media.k;
      el.classList.add('ready');
      el.innerHTML=k==='image'?`<img src="${url}" alt="Fotoğraf" onclick="event.stopPropagation();openMedia('${id}')">`:k==='video'?`<video src="${url}" controls playsinline preload="metadata" onclick="event.stopPropagation()"></video>`:`<audio src="${url}" controls preload="metadata" onclick="event.stopPropagation()"></audio>${st.media.d?`<small class="adur">${fmtDur(st.media.d)}</small>`:''}`;
    }).catch(()=>{if(el.isConnected)el.innerHTML=`<span class="mm-load err">${ic('alert','sm')}Medya açılamadı</span>`});
  });
}
window.openMedia=async id=>{
  const st=msgStore.get(id),p=mediaCache.get(id);if(!st||!p)return;
  const url=await p.catch(()=>null);if(!url)return;
  $('storyBox').innerHTML=`<div class="vtop"><b>@${esc(memberInfo.get(st.sender)?.username||'')}</b><button class="x" onclick="closeStory()" aria-label="Kapat">${ic('close','sm')}</button></div>`+(st.media.k==='video'?`<video src="${url}" controls autoplay playsinline></video>`:`<img src="${url}" alt="">`);
  $('storyViewer').classList.add('show');
};
window.saveMedia=async id=>{
  closeSheet();const st=msgStore.get(id);if(!st?.mediaPath)return;
  let p=mediaCache.get(id);if(!p){p=decryptMedia(st,roomAesKey);mediaCache.set(id,p);p.catch(()=>mediaCache.delete(id))}
  const url=await p.catch(()=>null);if(!url){toastErr('Medya henüz çözülmedi');return}
  const ext=(st.media.mt||'').split('/')[1]?.split(';')[0]||'bin';
  const a=document.createElement('a');a.href=url;a.download=st.media.n||'yerligram-'+Date.now()+'.'+ext;document.body.appendChild(a);a.click();a.remove();
};
async function encryptBlob(blob,key){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const ct=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},key,await blob.arrayBuffer()));
  const out=new Uint8Array(12+ct.length);out.set(iv,0);out.set(ct,12);
  return new Blob([out],{type:'application/octet-stream'});
}
async function prepareImage(file){
  if(file.type==='image/gif')return {blob:file,mt:'image/gif'};
  const bmp=await createImageBitmap(file),sc=Math.min(1,1600/Math.max(bmp.width,bmp.height));
  const w=Math.round(bmp.width*sc),h=Math.round(bmp.height*sc),cv=document.createElement('canvas');cv.width=w;cv.height=h;cv.getContext('2d').drawImage(bmp,0,0,w,h);
  const blob=await new Promise(r=>cv.toBlob(r,'image/jpeg',.86));
  return {blob,mt:'image/jpeg',w,h};
}
/* medya mesajı gönder: blob'u oda anahtarıyla şifrele, yükle, şifreli üst veriyle mesaj ekle */
async function sendMediaBlob(blob,meta,caption='',once=false){
  if(!roomAesKey||!activeRoom)throw new Error('Şifreleme hazır değil.');
  if(blob.size>40*1024*1024)throw new Error('Dosya çok büyük (en fazla 40 MB).');
  const room=activeRoom,key=roomAesKey;
  const path=`${user.id}/dm/${crypto.randomUUID()}.enc`;
  const {error:ue}=await sb.storage.from(BUCKET).upload(path,await encryptBlob(blob,key),{contentType:'application/octet-stream',upsert:false,cacheControl:'31536000'});
  if(ue)throw new Error('Yüklenemedi: '+ue.message);
  const enc=await encryptText(buildBody({text:caption,media:{...meta,s:blob.size},reply:replyTo?{n:replyTo.name,t:replyTo.text}:null}),key);
  const {error}=await sb.from('chat_messages').insert({room_id:room,sender_id:user.id,media_path:path,...(once?{view_once:true}:{}),...enc});
  if(error){await sb.storage.from(BUCKET).remove([path]);throw error}
  clearReply();
}
$('dmFile').addEventListener('change',e=>{const f=e.target.files?.[0];e.target.value='';if(f)openMediaPreview(f)});
let pendingFile=null,pendingUrl=null;
function openMediaPreview(file){
  if(!roomAesKey){toastErr('Şifreleme hazır değil.');return}
  const isVid=file.type.startsWith('video/'),isImg=file.type.startsWith('image/');
  if(!isVid&&!isImg){toastErr('Yalnızca fotoğraf veya video gönderilebilir.');return}
  if(file.size>40*1024*1024){toastErr('Dosya çok büyük (en fazla 40 MB).');return}
  pendingFile=file;if(pendingUrl)URL.revokeObjectURL(pendingUrl);pendingUrl=URL.createObjectURL(file);
  openSheet(`<h2 class="sheet-title">${isVid?'Video':'Fotoğraf'} gönder</h2><div class="mprev">${isVid?`<video src="${pendingUrl}" controls playsinline muted></video>`:`<img src="${pendingUrl}" alt="">`}</div><input class="input" id="mediaCap" placeholder="Açıklama ekle (isteğe bağlı)" maxlength="500" autocomplete="off">${isImg?'<label class="once-row"><input type="checkbox" id="mediaOnce">Tek seferlik (bir kez açılır)</label>':''}<p class="small" style="margin-top:8px">${ic('lock','sm')} Dosya cihazında şifrelenir; sunucu içeriğini göremez.</p><div class="sheet-actions"><button class="btn" onclick="closeSheet()">Vazgeç</button><button class="btn primary" id="mediaGo" onclick="sendPickedMedia()">Gönder</button></div>`);
}
window.sendPickedMedia=async()=>{
  const f=pendingFile;if(!f)return;const cap=$('mediaCap').value.trim(),once=!!$('mediaOnce')?.checked;$('mediaGo').disabled=true;$('mediaGo').textContent='Gönderiliyor…';
  try{
    if(f.type.startsWith('video/'))await sendMediaBlob(f,{k:'video',mt:f.type.split(';')[0]||'video/mp4'},cap);
    else{const im=await prepareImage(f);await sendMediaBlob(im.blob,{k:'image',mt:im.mt,w:im.w,h:im.h},cap,once)}
    closeSheet();pendingFile=null;await loadMessages(true);
  }catch(e){toastErr(e.message);$('mediaGo').disabled=false;$('mediaGo').textContent='Gönder'}
};
/* ---------- sesli mesaj ---------- */
let rec=null;
window.startVoice=async()=>{
  if(!roomAesKey||!activeRoom){toastErr('Şifreleme hazır değil.');return}
  if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){toastErr('Bu tarayıcı ses kaydını desteklemiyor.');return}
  let stream;try{stream=await navigator.mediaDevices.getUserMedia({audio:true})}catch{toastErr('Mikrofon izni gerekli.');return}
  const mt=['audio/webm;codecs=opus','audio/webm','audio/mp4'].find(t=>MediaRecorder.isTypeSupported?.(t))||'';
  const mr=new MediaRecorder(stream,mt?{mimeType:mt}:undefined),chunks=[];
  mr.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
  rec={mr,stream,chunks,t0:Date.now(),mt:(mr.mimeType||mt||'audio/webm').split(';')[0]};
  mr.start(250);
  $('composerBar').classList.add('hidden');$('recBar').classList.remove('hidden');$('recTime').textContent='0:00';
  rec.timer=setInterval(()=>{const s=(Date.now()-rec.t0)/1000;$('recTime').textContent=fmtDur(s);if(s>=300)finishVoice()},250);
};
function endVoice(cancel){
  if(!rec)return;const r=rec;rec=null;clearInterval(r.timer);
  $('recBar').classList.add('hidden');$('composerBar').classList.remove('hidden');
  const dur=Math.round((Date.now()-r.t0)/1000);
  r.mr.onstop=async()=>{
    r.stream.getTracks().forEach(t=>t.stop());
    if(cancel||dur<1)return;
    try{await sendMediaBlob(new Blob(r.chunks,{type:r.mt}),{k:'audio',mt:r.mt,d:dur});await loadMessages(true)}catch(e){toastErr('Sesli mesaj gönderilemedi: '+e.message)}
  };
  try{r.mr.stop()}catch{r.stream.getTracks().forEach(t=>t.stop())}
}
window.cancelVoice=()=>endVoice(true);
window.finishVoice=()=>endVoice(false);

/* ---------- mesaj menüsü: tepki, yanıtla, düzenle, kopyala, sil ---------- */
const QUICK=['❤️','😂','😮','😢','👍','🙏'];
window.msgMenu=id=>{
  const m=msgStore.get(id);if(!m)return;
  const items=[];
  const mine=(reactMap.get(id)||[]).find(r=>r.user_id===user.id)?.emoji;
  if(!m.deleted){
    items.push(`<button class="menu-item" onclick="setReply('${id}')"><span class="ico">${ic('reply')}</span><div><b>Yanıtla</b><small>Bu mesajı alıntıla</small></div></button>`);
    if(m.text)items.push(`<button class="menu-item" onclick="copyMsg('${id}')"><span class="ico">${ic('copy')}</span><div><b>Kopyala</b><small>Metni panoya al</small></div></button>`);
    if(m.media&&!m.once&&m.media.k!=='audio')items.push(`<button class="menu-item" onclick="saveMedia('${id}')"><span class="ico">${ic('down')}</span><div><b>Cihaza kaydet</b><small>Şifresi çözülmüş dosyayı indir</small></div></button>`);
    if(!m.once)items.push(`<button class="menu-item" onclick="forwardMsg('${id}')"><span class="ico">${ic('share')}</span><div><b>İlet</b><small>Başka sohbete gönder</small></div></button>`);
    items.push(`<button class="menu-item" onclick="toggleStar('${id}')"><span class="ico">${ic('star')}</span><div><b>${starred.has(id)?'Yıldızı kaldır':'Yıldızla'}</b><small>Yıldızlı mesajlarda sakla</small></div></button>`);
    if(m.own&&!m.media&&!m.post&&!m.loc)items.push(`<button class="menu-item" onclick="startEdit('${id}')"><span class="ico">${ic('edit')}</span><div><b>Düzenle</b><small>Mesaj metnini değiştir</small></div></button>`);
  }
  if(!m.own)items.push(`<button class="menu-item" onclick="reportMsg('${id}')"><span class="ico">${ic('flag')}</span><div><b>Şikâyet et</b><small>Bu kullanıcıyı mesaj nedeniyle bildir</small></div></button>`);
  items.push(`<button class="menu-item red" onclick="deleteForMe('${id}')"><span class="ico">${ic('trash')}</span><div><b>Benden sil</b><small>Yalnızca senin ekranından kalkar</small></div></button>`);
  if(m.own&&!m.deleted)items.push(`<button class="menu-item red" onclick="deleteForAll('${id}')"><span class="ico">${ic('trash')}</span><div><b>Herkesten sil</b><small>Herkeste “silindi” olarak görünür</small></div></button>`);
  openSheet(`<h2 class="sheet-title">Mesaj</h2>${m.deleted?'':`<div class="react-pick">${QUICK.map(e=>`<button class="${mine===e?'on':''}" onclick="reactMsg('${id}','${e}');closeSheet()">${e}</button>`).join('')}</div>`}${m.deleted||!m.text?'':`<p class="sheet-sub" style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(m.text.slice(0,160))}</p>`}<div class="menu">${items.join('')}</div>`);
};
window.reactMsg=async(id,emoji)=>{
  if(!activeRoom)return;
  const list=(reactMap.get(id)||[]).filter(r=>r.user_id!==user.id),mine=(reactMap.get(id)||[]).find(r=>r.user_id===user.id);
  const remove=mine?.emoji===emoji;
  if(!remove)list.push({message_id:id,user_id:user.id,emoji});
  reactMap.set(id,list);renderMessages(lastRows,false);
  const {error}=remove?await sb.from('chat_reactions').delete().eq('message_id',id).eq('user_id',user.id):await sb.from('chat_reactions').upsert({message_id:id,room_id:activeRoom,user_id:user.id,emoji},{onConflict:'message_id,user_id'});
  if(error){toastErr('Tepki kaydedilemedi: '+error.message);loadMessages(true)}
};
window.copyMsg=async id=>{const m=msgStore.get(id);closeSheet();if(!m)return;try{await navigator.clipboard.writeText(m.text);toast('Kopyalandı')}catch{toastErr('Kopyalanamadı')}};
window.setReply=id=>{
  const m=msgStore.get(id);if(!m)return;closeSheet();cancelEdit();
  const who=m.own?'Sen':'@'+(memberInfo.get(m.sender)?.username||activePeerName);
  replyTo={id,name:who,text:(m.text||(m.media?({image:'Fotoğraf',video:'Video',audio:'Sesli mesaj'}[m.media.k]):'Gönderi')).slice(0,140)};
  $('replyBar').innerHTML=`<span class="quote"><b>${esc(replyTo.name)}</b>${esc(replyTo.text)}</span><button class="icon-btn plain" onclick="clearReply()" aria-label="Yanıtı iptal et">${ic('close')}</button>`;
  $('replyBar').classList.remove('hidden');$('messageInput').focus();
};
window.clearReply=()=>{replyTo=null;if(!editing){$('replyBar').classList.add('hidden');$('replyBar').innerHTML=''}};
window.startEdit=id=>{
  const m=msgStore.get(id);if(!m||!m.own)return;closeSheet();clearReply();
  editing={id,reply:m.reply||null};
  $('replyBar').innerHTML=`<span class="quote"><b>Mesajı düzenle</b>${esc(m.text.slice(0,140))}</span><button class="icon-btn plain" onclick="cancelEdit(true)" aria-label="Düzenlemeyi iptal et">${ic('close')}</button>`;
  $('replyBar').classList.remove('hidden');$('messageInput').value=m.text;syncComposer();$('messageInput').focus();
};
window.cancelEdit=(clearInput=false)=>{if(!editing)return;editing=null;$('replyBar').classList.add('hidden');$('replyBar').innerHTML='';if(clearInput){$('messageInput').value='';syncComposer()}};
window.deleteForMe=async id=>{
  closeSheet();
  hiddenSet.add(id);saveHiddenLocal();
  if(hiddenRemoteOk){const {error}=await sb.from('chat_hidden_messages').insert({user_id:user.id,message_id:id});if(error&&error.code!=='23505')hiddenRemoteOk=false}
  await loadMessages(true);toast('Mesaj senden silindi');
};
window.deleteForAll=async id=>{
  const ok=await askConfirm({title:'Herkesten silinsin mi?',text:'Mesaj herkeste kaldırılır; yerinde “Bu mesaj silindi” görünür. Bu geri alınamaz.',ok:'Herkesten sil',danger:true});
  if(!ok)return;
  const path=msgStore.get(id)?.mediaPath;
  const {data,error}=await sb.from('chat_messages').update({deleted_at:new Date().toISOString(),ciphertext:'',nonce:'deleted',media_path:null}).eq('id',id).eq('sender_id',user.id).select('id');
  if(error||!data?.length){toastErr(error?'Silinemedi: '+error.message:'Silinemedi. Yalnızca kendi mesajını herkesten silebilirsin.');return}
  if(path)sb.storage.from(BUCKET).remove([path]).then(()=>{},()=>{});
  await loadMessages(true);toast('Mesaj herkesten silindi');
};
window.sendMessage=async()=>{
  const input=$('messageInput'),value=input.value.trim();
  if(!value||!activeRoom)return;
  if(!roomAesKey){statusErr='Şifreleme hazır değil; mesaj gönderilmedi.';renderStatus();return}
  $('sendBtn').disabled=true;
  try{
    if(editing){
      const enc=await encryptText(buildBody({text:value,reply:editing.reply}));
      const {data,error}=await sb.from('chat_messages').update({...enc,edited_at:new Date().toISOString()}).eq('id',editing.id).eq('sender_id',user.id).is('deleted_at',null).select('id');
      if(error||!data?.length)throw error||new Error('Mesaj düzenlenemedi.');
      editing=null;$('replyBar').classList.add('hidden');$('replyBar').innerHTML='';
    }else{
      const enc=await encryptText(buildBody({text:value,reply:replyTo?{n:replyTo.name,t:replyTo.text}:null}));
      const {error}=await sb.from('chat_messages').insert({room_id:activeRoom,sender_id:user.id,...enc});
      if(error)throw error;
      clearReply();
    }
    input.value='';statusErr=null;renderStatus();syncComposer();await loadMessages(true);
  }catch(e){statusErr=/row-level/.test(e.message)?'Bu kişi şu an senden mesaj kabul etmiyor.':'Gönderilemedi: '+e.message;renderStatus();syncComposer()}
  input.focus();
};

/* ---------- grup sohbeti ---------- */
const pk={picked:new Map(),exclude:new Set(),onDone:null,needTitle:false,ok:'Oluştur',title:'Yeni grup'};
async function pickerList(){
  const q=($('pkSearch')?.value||'').trim().replace(/[,%()]/g,'');let rows=[];
  if(q.length>=2){const {data}=await sb.rpc('search_profiles',{p_query:q,p_limit:20});rows=data||[]}
  else if(followingSet.size){const {data}=await sb.from('profiles').select('id,username,display_name').in('id',[...followingSet].slice(0,40));rows=data||[]}
  rows=rows.filter(x=>x.id!==user.id&&!pk.exclude.has(x.id));
  const box=$('pkResults');if(!box)return;
  box.innerHTML=rows.map(x=>`<div class="userrow"><span style="display:flex;align-items:center;gap:12px;flex:1;min-width:0">${avatar(x.username,42)}<span class="who"><b>@${esc(x.username)}</b><small>${esc(x.display_name||'')}</small></span></span><button class="btn sm ${pk.picked.has(x.id)?'':'primary'}" data-id="${x.id}" data-u="${esc(x.username)}" onclick="pkToggle(this.dataset.id,this.dataset.u)">${pk.picked.has(x.id)?'Çıkar':'Ekle'}</button></div>`).join('')||`<div class="empty" style="padding:14px"><b>${q.length>=2?'Kullanıcı bulunamadı':'Takip ettiklerin burada çıkar, ya da ara'}</b></div>`;
}
function pkPaint(){
  $('pkPicked').innerHTML=[...pk.picked].map(([id,u])=>`<span class="chip on">@${esc(u)}</span>`).join('');
  $('pkGo').disabled=!pk.picked.size;$('pkGo').textContent=pk.ok+(pk.picked.size?` (${pk.picked.size})`:'');
}
window.pkToggle=(id,u)=>{pk.picked.has(id)?pk.picked.delete(id):pk.picked.set(id,u);pkPaint();pickerList()};
function openPicker(o){
  Object.assign(pk,{picked:new Map(),exclude:new Set(),onDone:null,needTitle:false,ok:'Oluştur',title:'Yeni grup'},o);
  openSheet(`<h2 class="sheet-title">${esc(pk.title)}</h2>${pk.needTitle?`<input class="input" id="pkTitle" placeholder="Grup adı" maxlength="60" autocomplete="off" style="margin-bottom:10px">`:''}<div class="searchbar" style="margin-bottom:10px">${ic('search')}<input class="input" id="pkSearch" placeholder="Üye ara…" autocomplete="off"></div><div id="pkPicked" class="chips" style="margin-bottom:8px"></div><div id="pkResults" class="pk-list"></div><div class="sheet-actions"><button class="btn" onclick="closeSheet()">Vazgeç</button><button class="btn primary" id="pkGo" onclick="pkDone()" disabled>${esc(pk.ok)}</button></div>`);
  $('pkSearch').addEventListener('input',debounce(pickerList,250));pkPaint();pickerList();
}
window.pkDone=async()=>{
  const title=pk.needTitle?$('pkTitle').value.trim():'';
  if(pk.needTitle&&!title){toastErr('Grup adı gir.');return}
  $('pkGo').disabled=true;
  try{await pk.onDone([...pk.picked.keys()],title)}catch(e){toastErr(e.message);$('pkGo').disabled=false}
};
window.newGroup=()=>openPicker({needTitle:true,title:'Yeni grup',ok:'Grubu kur',onDone:async(ids,title)=>{
  const {data:rid,error}=await sb.rpc('create_group_room',{p_title:title,p_members:ids});
  if(error)throw error;
  await giveGroupKey(rid,crypto.getRandomValues(new Uint8Array(32)),[user.id,...ids]);
  closeSheet();toast('Grup kuruldu');await openRoom(rid,null,title);
}});
async function myRole(){return memberInfo.get(user.id)?.role||'member'}
window.groupInfo=async()=>{
  try{await loadMembers(activeRoom)}catch{}
  const role=await myRole(),adm=role==='owner'||role==='admin';
  const rows=[...memberInfo.values()].sort((a,b)=>({owner:0,admin:1,member:2}[a.role]-{owner:0,admin:1,member:2}[b.role]));
  openSheet(`<h2 class="sheet-title">${esc(activePeerName)}</h2><p class="sheet-sub">${memberInfo.size} üye · uçtan uca şifreli grup</p>
    <div class="menu" style="margin-bottom:10px">${adm?`<button class="menu-item acc" onclick="addGroupMembers()"><span class="ico">${ic('userplus')}</span><div><b>Üye ekle</b><small>En fazla 50 kişi</small></div></button><button class="menu-item" onclick="renameGroup()"><span class="ico">${ic('edit')}</span><div><b>Grup adını değiştir</b></div></button>`:''}<button class="menu-item" onclick="resendKeys()"><span class="ico">${ic('lock')}</span><div><b>Anahtarı üyelere gönder</b><small>Yeni eklenen üye mesajları açamıyorsa</small></div></button></div>
    ${rows.map(m=>`<div class="userrow"><span style="display:flex;align-items:center;gap:12px;flex:1;min-width:0">${avatar(m.username,42)}<span class="who"><b>@${esc(m.username)} ${m.role==='owner'?'<span class="tag">Sahip</span>':m.role==='admin'?'<span class="tag">Yönetici</span>':''}${m.user_id===user.id?'<span class="tag">Sen</span>':''}</b><small>${esc(m.display)}</small></span></span>${adm&&m.user_id!==user.id&&m.role!=='owner'?`<button class="btn sm danger" data-id="${m.user_id}" data-u="${esc(m.username)}" onclick="removeMember(this.dataset.id,this.dataset.u)">Çıkar</button>`:''}</div>`).join('')}
    <div class="sheet-actions"><button class="btn primary" onclick="closeSheet()">Tamam</button></div>`);
};
window.addGroupMembers=()=>openPicker({title:'Gruba üye ekle',ok:'Ekle',exclude:new Set(memberInfo.keys()),onDone:async ids=>{
  if(!roomFp?.raw)throw new Error('Grup anahtarın hazır değil.');
  const {error}=await sb.rpc('add_group_members',{p_room:activeRoom,p_members:ids});if(error)throw error;
  await giveGroupKey(activeRoom,roomFp.raw,ids);await loadMembers(activeRoom);
  toast('Üyeler eklendi');groupInfo();
}});
window.removeMember=async(id,name)=>{
  const ok=await askConfirm({title:`@${name} gruptan çıkarılsın mı?`,text:'Üye yeni mesajları göremez.',ok:'Çıkar',danger:true});
  if(!ok){groupInfo();return}
  const {error}=await sb.rpc('remove_group_member',{p_room:activeRoom,p_user:id});
  if(error){toastErr(error.message);return}
  toast('Üye çıkarıldı');groupInfo();
};
window.renameGroup=()=>{
  openSheet(`<h2 class="sheet-title">Grup adı</h2><input class="input" id="grpName" maxlength="60" value="${esc(activePeerName)}"><div class="sheet-actions"><button class="btn" onclick="groupInfo()">Vazgeç</button><button class="btn primary" onclick="renameGroupDo()">Kaydet</button></div>`);
};
window.renameGroupDo=async()=>{
  const t=$('grpName').value.trim();if(!t)return;
  const {error}=await sb.rpc('rename_group',{p_room:activeRoom,p_title:t});
  if(error){toastErr(error.message);return}
  activePeerName=t;paintHeader();toast('Ad değişti');groupInfo();
};
window.resendKeys=async()=>{
  try{if(!roomFp?.raw)throw new Error('Grup anahtarın hazır değil.');await loadMembers(activeRoom);await giveGroupKey(activeRoom,roomFp.raw,[...memberInfo.keys()]);toast('Anahtar tüm üyelere gönderildi')}catch(e){toastErr(e.message)}
};
window.leaveGroupAsk=async()=>{
  const ok=await askConfirm({title:'Gruptan ayrılasın mı?',text:'Bu gruptaki mesajları artık göremezsin. Tekrar katılmak için yönetici seni eklemeli.',ok:'Ayrıl',danger:true});
  if(!ok)return;
  const room=activeRoom,{error}=await sb.rpc('leave_group',{p_room:room});
  if(error){toastErr(error.message);return}
  cryptoCache.delete(room);toast('Gruptan ayrıldın');backToRooms();
};

/* ---------- gönderiyi mesajla paylaş ---------- */
window.shareToChat=async postId=>{
  openSheet(`<h2 class="sheet-title">Mesajla gönder</h2><div id="shareRooms"><div class="skel" style="height:50px"></div></div>`);
  const {data}=await sb.from('chat_members').select('room_id,chat_rooms(room_type,title)').eq('user_id',user.id);
  const rooms=data||[];if(!rooms.length){$('shareRooms').innerHTML=`<div class="empty"><b>Henüz sohbetin yok</b></div>`;return}
  const {data:all}=await sb.from('chat_members').select('room_id,user_id').in('room_id',rooms.map(r=>r.room_id));
  const uids=[...new Set((all||[]).map(r=>r.user_id).filter(x=>x!==user.id))];
  const {data:ps}=uids.length?await sb.from('profiles').select('id,username').in('id',uids):{data:[]};
  const pm=Object.fromEntries((ps||[]).map(p=>[p.id,p.username]));
  $('shareRooms').innerHTML=rooms.map(r=>{
    const g=r.chat_rooms?.room_type==='group',peer=(all||[]).find(x=>x.room_id===r.room_id&&x.user_id!==user.id)?.user_id,name=g?r.chat_rooms.title:(pm[peer]||'Sohbet');
    return `<div class="userrow"><span style="display:flex;align-items:center;gap:12px;flex:1;min-width:0">${avatar(name,42)}<span class="who"><b>${esc(name)}</b><small>${g?'Grup':'Özel sohbet'}</small></span></span><button class="btn sm primary" data-r="${r.room_id}" data-g="${g?1:0}" data-p="${peer||''}" onclick="shareSend(this,'${postId}')">Gönder</button></div>`}).join('');
};
window.shareSend=async(btn,postId)=>{
  btn.disabled=true;
  try{
    const c=await roomCrypto(btn.dataset.g==='1'?'group':'direct',btn.dataset.p||null,btn.dataset.r);
    const cap=(postStore.get(postId)?.caption||'').slice(0,80);
    const enc=await encryptText(buildBody({text:cap||'Bir gönderi paylaştı',post:postId}),c.key);
    const {error}=await sb.from('chat_messages').insert({room_id:btn.dataset.r,sender_id:user.id,...enc});
    if(error)throw error;
    btn.textContent='Gönderildi';
  }catch(e){toastErr(e.message);btn.disabled=false}
};

/* ---------- aramalar ---------- */
let callTimer=null,callStart=0,ringCtx=null,ringT=null,ringTimeout=null;
function setCallState(t){$('callState').textContent=t}
function openCallUi(type,title,state='live'){
  const m=$('callModal');m.dataset.type=type;m.dataset.state=state;$('callAva').innerHTML=avatar(activePeerName,120);
  $('callTitle').textContent=title;
  $('localVideo').style.display=type==='video'&&state==='live'?'block':'none';
  $('micBtn').classList.remove('off');$('micBtn').innerHTML=ic('mic');
  $('camBtn').classList.remove('off');$('camBtn').innerHTML=ic('video');$('camBtn').style.display=type==='video'?'':'none';
  m.classList.add('show');
}
function startRing(){
  try{
    navigator.vibrate?.([400,200,400]);
    ringCtx=new (window.AudioContext||window.webkitAudioContext)();
    const beep=f=>{const c=ringCtx,o=c.createOscillator(),g=c.createGain();o.type='sine';o.frequency.value=f;g.gain.setValueAtTime(.0001,c.currentTime);g.gain.exponentialRampToValueAtTime(.18,c.currentTime+.04);g.gain.exponentialRampToValueAtTime(.0001,c.currentTime+.5);o.connect(g);g.connect(c.destination);o.start();o.stop(c.currentTime+.55)};
    const ring=()=>{beep(659);setTimeout(()=>ringCtx&&beep(523),260);navigator.vibrate?.([400,200,400])};
    ring();ringT=setInterval(ring,2400);
  }catch{}
}
function stopRing(){clearInterval(ringT);ringT=null;try{navigator.vibrate?.(0)}catch{}try{ringCtx?.close()}catch{}ringCtx=null}
function setupPeer(){
  callPc=new RTCPeerConnection(RTC_CONFIG);queuedLocalIce=[];localIceReady=false;
  callPc.ontrack=e=>{const stream=e.streams[0];$('remoteVideo').srcObject=stream;$('remoteAudio').srcObject=stream;$('remoteAudio').play?.().catch(()=>{});$('remoteVideo').play?.().catch(()=>{})};
  callPc.onicecandidate=e=>{if(e.candidate){const c=e.candidate.toJSON();if(localIceReady)signal({candidate:c});else queuedLocalIce.push(c)}};
  callPc.onconnectionstatechange=()=>{
    const s=callPc?.connectionState;
    if(s==='connected'){clearTimeout(ringTimeout);callStart=Date.now();clearInterval(callTimer);callTimer=setInterval(()=>{const t=Math.floor((Date.now()-callStart)/1000);setCallState(String(Math.floor(t/60)).padStart(2,'0')+':'+String(t%60).padStart(2,'0'))},500)}
    else if(s==='connecting')setCallState('Bağlanıyor…');
    else if(s==='disconnected')setCallState('Bağlantı zayıf…');
    else if(s==='failed'){clearInterval(callTimer);setCallState('Bağlantı kurulamadı. Bu ağ TURN gerektiriyor olabilir.')}
  };
  localStream.getTracks().forEach(t=>callPc.addTrack(t,localStream));
}
async function flushIce(){if(!callPc?.remoteDescription)return;for(const c of pendingIce.splice(0)){try{await callPc.addIceCandidate(new RTCIceCandidate(c))}catch(e){console.warn('ICE candidate',e)}}}
async function enableLocalIce(){localIceReady=true;for(const c of queuedLocalIce.splice(0))await signal({candidate:c})}
window.startCall=async type=>{
  if(!activeRoom||!activePeer){toastErr('Önce birebir sohbet aç.');return}
  if(!channelReady){toastErr('Gerçek zamanlı bağlantı hazır değil. Sohbeti yeniden aç.');return}
  if(callPc||pendingOffer){toastErr('Zaten bir arama sürüyor.');return}
  try{
    pendingIce=[];
    localStream=await navigator.mediaDevices.getUserMedia({audio:true,video:type==='video'});
    $('localVideo').srcObject=localStream;
    openCallUi(type,'@'+activePeerName);setCallState('Aranıyor…');
    setupPeer();
    const {data:call,error}=await sb.from('call_sessions').insert({room_id:activeRoom,caller_id:user.id,callee_id:activePeer,call_type:type}).select().single();
    if(error)throw error;
    activeCallId=call.id;
    const offer=await callPc.createOffer();await callPc.setLocalDescription(offer);
    await signal({offer:callPc.localDescription.toJSON(),callId:activeCallId,caller:true,callType:type});
    await enableLocalIce();
    setCallState('Çalıyor…');
    ringTimeout=setTimeout(()=>{if(callPc&&callPc.connectionState!=='connected'){toastErr('Cevap verilmedi');endCall()}},45000);
  }catch(e){toastErr(e.message||'Arama başlatılamadı');await endCall()}
};
async function signal(payload){if(roomChannel&&channelReady)await roomChannel.send({type:'broadcast',event:'rtc-signal',payload:{...payload,from:user.id}})}
async function handleSignal(p){
  if(!p||p.from===user.id)return;
  try{
    if(p.hangup){
      if(pendingOffer){pendingOffer=null;pendingIce=[];stopRing();$('callModal').classList.remove('show');toastErr('Cevapsız arama')}
      else await endCall(true);
      return;
    }
    if(p.decline){toastErr(p.busy?'Kullanıcı meşgul':'Arama reddedildi');await endCall(true);return}
    if(p.offer){
      if(callPc||pendingOffer){await signal({decline:true,busy:true});return}
      pendingOffer=p;activeCallId=p.callId;pendingIce=[];
      openCallUi(p.callType,'@'+activePeerName,'incoming');
      setCallState(p.callType==='video'?'Görüntülü arama':'Sesli arama');startRing();return;
    }
    if(p.answer&&callPc){await callPc.setRemoteDescription(new RTCSessionDescription(p.answer));await flushIce();setCallState('Bağlanıyor…');return}
    if(p.candidate){
      if(callPc&&callPc.remoteDescription)await callPc.addIceCandidate(new RTCIceCandidate(p.candidate));
      else pendingIce.push(p.candidate);
    }
  }catch(e){setCallState('Bağlantı hatası: '+e.message)}
}
window.acceptCall=async()=>{
  const p=pendingOffer;if(!p)return;pendingOffer=null;stopRing();
  try{
    localStream=await navigator.mediaDevices.getUserMedia({audio:true,video:p.callType==='video'});
    $('localVideo').srcObject=localStream;
    openCallUi(p.callType,'@'+activePeerName,'live');setCallState('Bağlanılıyor…');
    setupPeer();
    await callPc.setRemoteDescription(new RTCSessionDescription(p.offer));await flushIce();
    const answer=await callPc.createAnswer();await callPc.setLocalDescription(answer);
    await sb.from('call_sessions').update({status:'accepted'}).eq('id',p.callId);
    await signal({answer:callPc.localDescription.toJSON(),callId:p.callId});await enableLocalIce();
  }catch(e){toastErr(e.message||'Arama cevaplanamadı');await signal({hangup:true}).catch(()=>{});await endCall(true)}
};
window.declineCall=async()=>{
  const p=pendingOffer;pendingOffer=null;stopRing();pendingIce=[];
  $('callModal').classList.remove('show');
  if(p){await signal({decline:true}).catch(()=>{});await sb.from('call_sessions').update({status:'ended',ended_at:new Date().toISOString()}).eq('id',p.callId)}
  activeCallId=null;
};
window.toggleMic=()=>{const t=localStream?.getAudioTracks()[0];if(!t)return;t.enabled=!t.enabled;$('micBtn').classList.toggle('off',!t.enabled);$('micBtn').innerHTML=ic(t.enabled?'mic':'micoff')};
window.toggleCam=()=>{const t=localStream?.getVideoTracks()[0];if(!t)return;t.enabled=!t.enabled;$('camBtn').classList.toggle('off',!t.enabled);$('camBtn').innerHTML=ic(t.enabled?'video':'camoff')};
window.endCall=async(fromRemote=false)=>{
  try{
    clearTimeout(ringTimeout);stopRing();pendingOffer=null;
    if(!fromRemote&&callPc)await signal({hangup:true}).catch(()=>{});
    if(activeCallId)await sb.from('call_sessions').update({status:'ended',ended_at:new Date().toISOString()}).eq('id',activeCallId);
    clearInterval(callTimer);
    if(callPc){callPc.close();callPc=null}
    if(localStream)localStream.getTracks().forEach(t=>t.stop());
    localStream=null;pendingIce=[];queuedLocalIce=[];localIceReady=false;activeCallId=null;
    $('callModal').classList.remove('show');
    $('remoteVideo').srcObject=null;$('localVideo').srcObject=null;$('remoteAudio').srcObject=null;
  }catch(e){console.warn(e)}
};

/* ---------- güvenlik: engelle / kısıtla / şikâyet ---------- */
async function safetyAction(table,field,targetId,extra={}){
  const {error}=await sb.from(table).upsert({[field]:user.id,target_user_id:targetId,...extra},{onConflict:field+',target_user_id'});
  if(error)throw error;
}
window.userSafetyMenu=id=>{
  openSheet(`<h2 class="sheet-title">Kullanıcı işlemleri</h2><p class="sheet-sub">Bu hesapla ilgili ne yapmak istersin?</p><div class="menu">
    <button class="menu-item" onclick="restrictUser('${id}')"><span class="ico">${ic('shield')}</span><div><b>Kısıtla</b><small>Etkileşimlerini sınırla</small></div></button>
    <button class="menu-item" onclick="reportUser('${id}')"><span class="ico">${ic('flag')}</span><div><b>Şikâyet et</b><small>Spam, taciz, sahte hesap…</small></div></button>
    <button class="menu-item red" onclick="blockUser('${id}')"><span class="ico">${ic('ban')}</span><div><b>Engelle</b><small>Birbirinizin içeriklerini göremezsiniz</small></div></button>
  </div>`);
};
window.blockUser=async id=>{
  const ok=await askConfirm({title:'Kullanıcı engellensin mi?',text:'Birbirinizin içeriklerini ve etkileşimlerini göremezsiniz.',ok:'Engelle',danger:true});
  if(!ok)return;
  try{await safetyAction('user_blocks','blocker_id',id);toast('Kullanıcı engellendi');if(activeRoom&&activePeer===id)backToRooms();await loadFeed();await loadStories();loadSuggestions()}
  catch(e){toastErr('Engelleme başarısız: '+e.message)}
};
window.unblockUser=async id=>{
  const {error}=await sb.from('user_blocks').delete().eq('blocker_id',user.id).eq('target_user_id',id);
  if(error){toastErr('İşlem başarısız: '+error.message);return}
  blockedIds.delete(id);toast('Engel kaldırıldı');
  if($('blockList'))renderBlockList();
  loadFeed();loadStories();
};
window.restrictUser=async id=>{
  try{await safetyAction('user_restrictions','restrictor_id',id);restrictedSet.add(id);closeSheet();toast('Kullanıcı kısıtlandı')}
  catch(e){toastErr('Kısıtlama başarısız: '+e.message)}
};
let reportReason='',reportTarget=null;
function openReport(kind,id,sub,prefix=''){
  reportReason='';reportTarget={kind,id,prefix};
  const reasons=['Spam','Taciz veya zorbalık','Sahte hesap','Uygunsuz içerik','Şiddet veya nefret','Diğer'];
  openSheet(`<h2 class="sheet-title">Şikâyet et</h2><p class="sheet-sub">${esc(sub)}</p><div class="chips">${reasons.map(r=>`<button class="chip" onclick="pickReason(this)">${r}</button>`).join('')}</div><textarea class="input" id="reportNote" rows="3" maxlength="800" placeholder="İstersen ayrıntı ekle…"></textarea><div class="sheet-actions"><button class="btn" onclick="closeSheet()">Vazgeç</button><button class="btn primary" onclick="sendReport()">Gönder</button></div>`);
}
window.reportUser=id=>openReport('user',id,'Bu hesabı neden şikâyet ediyorsun?');
window.reportPost=id=>openReport('post',id,'Bu gönderiyi neden şikâyet ediyorsun?');
window.reportMsg=id=>{const m=msgStore.get(id);const tgt=m&&(m.sender||activePeer);if(!m||!tgt)return;closeSheet();openReport('user',tgt,'Bu kullanıcının mesajını neden şikâyet ediyorsun? (Mesajlar şifreli olduğu için içerik bize gönderilmez.)','Mesaj şikâyeti — ')};
window.pickReason=b=>{document.querySelectorAll('.sheet .chips .chip').forEach(c=>c.classList.toggle('on',c===b));reportReason=b.textContent};
window.sendReport=async()=>{
  if(!reportReason){toastErr('Bir neden seç.');return}
  const note=$('reportNote').value.trim();
  const reason=((reportTarget.prefix||'')+reportReason+(note?': '+note:'')).slice(0,1000);
  const row={reporter_id:user.id,reason,status:'pending'};
  if(reportTarget.kind==='post')row.post_id=reportTarget.id;else row.target_user_id=reportTarget.id;
  const {error}=await sb.from('user_reports').insert(row);
  if(error){toastErr(error.message.includes('row-level')?'Kendini şikâyet edemezsin.':'Şikâyet gönderilemedi: '+error.message);return}
  closeSheet();toast('Şikâyetin alındı. Teşekkürler.');
};

/* ---------- gönderi / klip menüsü ve silme ---------- */
window.postMenu=id=>{
  const p=postStore.get(id);if(!p)return;
  const own=p.user_id===user.id,reel=p.post_type==='reel';
  const items=[`<button class="menu-item" onclick="closeSheet();sharePost('${id}')"><span class="ico">${ic('share')}</span><div><b>Paylaş</b><small>Bağlantıyı gönder</small></div></button>`];
  items.push(`<button class="menu-item" onclick="pickFolder('${id}')"><span class="ico">${ic('bookmark')}</span><div><b>Klasöre kaydet</b><small>Kaydedilenlerini düzenle</small></div></button>`);
  if(own){
    items.push(`<button class="menu-item" onclick="togglePostFlag('${id}','hide_likes')"><span class="ico">${ic('heart')}</span><div><b>${p.hide_likes?'Beğeni sayısını göster':'Beğeni sayısını gizle'}</b></div></button>`);
    items.push(`<button class="menu-item" onclick="togglePostFlag('${id}','comments_off')"><span class="ico">${ic('comment')}</span><div><b>${p.comments_off?'Yorumları aç':'Yorumları kapat'}</b></div></button>`);
    if(!p.archived_at)items.push(`<button class="menu-item" onclick="togglePinPost('${id}')"><span class="ico">${ic('pin')}</span><div><b>${p.pinned_at?'Sabitlemeyi kaldır':'Profile sabitle'}</b><small>En fazla 3 gönderi en üstte durur</small></div></button>`);
    items.push(`<button class="menu-item" onclick="toggleArchive('${id}')"><span class="ico">${ic('archive')}</span><div><b>${p.archived_at?'Arşivden çıkar':'Arşivle'}</b><small>${p.archived_at?'Profilinde yeniden görünür':'Herkesten gizlenir, sen arşivde görürsün'}</small></div></button>`);
  }
  if(own)items.push(`<button class="menu-item red" onclick="deletePost('${id}')"><span class="ico">${ic('trash')}</span><div><b>${reel?'Klibi sil':'Gönderiyi sil'}</b><small>Beğeni ve yorumlarla birlikte kalıcı olarak silinir</small></div></button>`);
  else{
    items.push(`<button class="menu-item" onclick="reportPost('${id}')"><span class="ico">${ic('flag')}</span><div><b>${reel?'Bu klibi':'Bu gönderiyi'} şikâyet et</b><small>Spam, uygunsuz içerik…</small></div></button>`);
    items.push(`<button class="menu-item red" onclick="userSafetyMenu('${p.user_id}')"><span class="ico">${ic('shield')}</span><div><b>@${esc(p.author?.username||'kullanıcı')} için işlemler</b><small>Kısıtla, şikâyet et veya engelle</small></div></button>`);
  }
  openSheet(`<h2 class="sheet-title">${reel?'Klip':'Gönderi'}</h2><div class="menu">${items.join('')}</div>`);
};
window.deletePost=async id=>{
  const p=postStore.get(id);if(!p||p.user_id!==user.id)return;
  const reel=p.post_type==='reel';
  const ok=await askConfirm({title:reel?'Klip silinsin mi?':'Gönderi silinsin mi?',text:'Beğeniler ve yorumlarla birlikte kalıcı olarak silinir. Bu geri alınamaz.',ok:'Sil',danger:true});
  if(!ok)return;
  const paths=(p.media_assets||[]).map(m=>m.object_path).filter(Boolean);
  const {data,error}=await sb.from('posts').delete().eq('id',id).eq('user_id',user.id).select('id');
  if(error||!data?.length){toastErr(error?'Silinemedi: '+error.message:'Silinemedi.');return}
  if(paths.length)sb.storage.from(BUCKET).remove(paths).then(()=>{},()=>{});
  postStore.delete(id);feedRows=feedRows.filter(x=>x.id!==id);exploreRows=exploreRows.filter(x=>x.id!==id);
  document.querySelectorAll(`.post[data-id="${id}"],.reel-card[data-id="${id}"]`).forEach(el=>el.remove());
  if(!document.querySelector('#reelList .reel-card'))renderReels();
  closeStory();renderExplore();renderProfTab();toast(reel?'Klip silindi':'Gönderi silindi');
};

/* ---------- sohbeti temizle ---------- */
window.clearChat=async()=>{
  const ok=await askConfirm({title:'Sohbet temizlensin mi?',text:'Bu sohbetteki tüm mesajlar yalnızca senin ekranından silinir. Karşı taraf etkilenmez.',ok:'Temizle',danger:true});
  if(!ok||!activeRoom)return;
  const {data,error}=await sb.from('chat_messages').select('id').eq('room_id',activeRoom).limit(5000);
  if(error){toastErr(error.message);return}
  const ids=(data||[]).map(x=>x.id);
  ids.forEach(i=>hiddenSet.add(i));saveHiddenLocal();
  if(hiddenRemoteOk&&ids.length){
    for(let i=0;i<ids.length;i+=500){
      const rows=ids.slice(i,i+500).map(id=>({user_id:user.id,message_id:id}));
      const {error:e}=await sb.from('chat_hidden_messages').upsert(rows,{onConflict:'user_id,message_id',ignoreDuplicates:true});
      if(e){hiddenRemoteOk=false;break}
    }
  }
  await loadMessages(true);toast('Sohbet temizlendi');
};

/* ---------- engellenenler ---------- */
async function renderBlockList(){
  const box=$('blockList');if(!box)return;
  const {data,error}=await sb.from('user_blocks').select('target_user_id').eq('blocker_id',user.id).order('created_at',{ascending:false});
  if(error){box.innerHTML=`<div class="muted" style="text-align:center;padding:18px 0">${esc(error.message)}</div>`;return}
  const ids=(data||[]).map(r=>r.target_user_id);
  if(!ids.length){box.innerHTML=`<div class="empty" style="margin:6px 0">${ic('ban')}<b>Kimseyi engellemedin</b>Engellediğin hesaplar burada görünür.</div>`;return}
  const {data:ps}=await sb.from('profiles').select('id,username,display_name').in('id',ids);
  const pm=Object.fromEntries((ps||[]).map(p=>[p.id,p]));
  box.innerHTML=ids.map(id=>{const p=pm[id],n=p?.username||'kullanıcı';return `<div class="userrow">${avatar(n,46)}<div class="who"><b>@${esc(n)}</b><small>${esc(p?.display_name||'')}</small></div><button class="btn sm" onclick="unblockUser('${id}')">Engeli kaldır</button></div>`}).join('');
}
window.openBlocked=()=>{
  openSheet(`<h2 class="sheet-title">Engellenenler</h2><p class="sheet-sub">Engellediğin hesaplar seni ve içeriklerini göremez, sana mesaj gönderemez.</p><div id="blockList"><div class="skel" style="height:56px"></div></div><div class="sheet-actions"><button class="btn primary" onclick="closeSheet()">Tamam</button></div>`);
  renderBlockList();
};

/* ============================================================
   v6: etiket/bahsetme, anket, öne çıkanlar, yakın arkadaşlar,
   arşiv/sabitleme, sessize alma, kaybolan mesajlar, sohbette arama
   ============================================================ */

/* ---------- @bahsetme ve #etiket ---------- */
function rich(t){
  return esc(t).replace(/(^|\s)([@#])([\p{L}\p{N}_.]{2,30})/gu,(m,pre,sym,word)=>{
    const w=word.replace(/\.+$/,''),rest=word.slice(w.length);if(!w)return m;
    return `${pre}<button class="tg" data-w="${w}" onclick="event.stopPropagation();${sym==='@'?'openByName':'openTag'}(this.dataset.w)">${sym}${w}</button>${rest}`;
  });
}
window.openByName=async name=>{
  const {data}=await sb.from('profiles').select('id').eq('username',name.toLocaleLowerCase('en')).maybeSingle();
  if(!data){toastErr('@'+name+' bulunamadı.');return}
  if($('storyViewer').classList.contains('show'))closeStory();
  openUser(data.id);
};
window.openTag=async tag=>{
  if($('storyViewer').classList.contains('show'))closeStory();
  openSheet(`<div class="sheet-pad"><h2 class="sheet-title">#${esc(tag)}</h2><p class="sheet-sub" id="tagSub">Aranıyor…</p><div class="mosaic plain" id="tagGrid"></div></div>`,{tall:true});
  const {data,error}=await sb.from('posts').select(POST_SEL).ilike('caption','%#'+tag+'%').is('archived_at',null).order('created_at',{ascending:false}).limit(60);
  const low=t=>String(t||'').toLocaleLowerCase('tr'),want='#'+low(tag);
  const rows=(data||[]).filter(p=>!blockedIds.has(p.user_id)&&low(p.caption).split(/[^\p{L}\p{N}_.#]+/u).some(w=>w.replace(/\.+$/,'')===want));
  await Promise.all([signedBatch(rows),loadPolls('post_id',rows.map(p=>p.id))]);rows.forEach(p=>postStore.set(p.id,p));
  if(!$('tagGrid'))return;
  $('tagSub').textContent=error?'Aranamadı: '+error.message:rows.length+' gönderi';
  $('tagGrid').innerHTML=rows.map(tileHtml).join('');
};

/* ---------- anket ---------- */
const polls=new Map(),postPolls=new Map(),storyPolls=new Map(),myVotes=new Map();
async function loadPolls(col,ids){
  if(!ids.length)return;
  try{
    const {data}=await sb.from('polls').select('id,post_id,story_id,question,options,counts').in(col,ids);
    const rows=data||[];if(!rows.length)return;
    const map=col==='post_id'?postPolls:storyPolls;
    for(const q of rows){polls.set(q.id,q);map.set(q[col],q)}
    const {data:v}=await sb.from('poll_votes').select('poll_id,option_idx').eq('user_id',user.id).in('poll_id',rows.map(q=>q.id));
    for(const x of v||[])myVotes.set(x.poll_id,x.option_idx);
  }catch(e){console.warn('anket',e)}
}
function pollHtml(q){
  if(!q)return '';
  const post=q.post_id?postStore.get(q.post_id):null;
  const owner=post?post.user_id:(window.storyCache||[]).find(s=>s.id===q.story_id)?.user_id;
  const my=myVotes.get(q.id),voted=my!=null,show=voted||owner===user.id;
  const counts=q.options.map((_,i)=>q.counts?.[i]||0),total=counts.reduce((a,b)=>a+b,0);
  return `<div class="poll${show?' done':''}${voted?' voted':''}" data-poll="${q.id}">${post&&post.caption===q.question?'':`<b class="poll-q">${esc(q.question)}</b>`}${q.options.map((o,i)=>{const pc=total?Math.round(counts[i]*100/total):0;return `<button class="popt${my===i?' me':''}" onclick="event.stopPropagation();votePoll('${q.id}',${i})"><i style="width:${show?pc:0}%"></i><span>${esc(o)}</span>${show?`<em>%${pc}</em>`:''}</button>`}).join('')}<small class="poll-n">${total} oy${show?'':' · sonuç oy verince görünür'}</small></div>`;
}
function repaintPoll(id){const q=polls.get(id);if(q)document.querySelectorAll(`[data-poll="${id}"]`).forEach(el=>{el.outerHTML=pollHtml(q)})}
window.votePoll=async(id,i)=>{
  const q=polls.get(id);if(!q||myVotes.has(id))return;
  myVotes.set(id,i);q.counts=[0,1,2,3].map(k=>(q.counts?.[k]||0)+(k===i?1:0));repaintPoll(id);
  const {error}=await sb.from('poll_votes').insert({poll_id:id,user_id:user.id,option_idx:i});
  if(error&&error.code!=='23505'){myVotes.delete(id);q.counts[i]--;repaintPoll(id);toastErr('Oy verilemedi: '+error.message)}
};
function setPoll(on){
  $('pollBox').classList.toggle('hidden',!on);$('pollToggle').classList.toggle('on',on);
  $('pollToggle').querySelector('span').textContent=on?'Anketi kaldır':'Anket ekle';
  if(!on)document.querySelectorAll('#pollBox input').forEach(i=>{i.value=''});
}
window.togglePoll=()=>setPoll($('pollBox').classList.contains('hidden'));
function readPoll(){
  if($('pollBox').classList.contains('hidden'))return null;
  const question=$('pollQ').value.trim(),options=[...document.querySelectorAll('#pollBox .poll-opt')].map(i=>i.value.trim()).filter(Boolean);
  if(!question)throw new Error('Anket sorusunu yaz.');
  if(options.length<2)throw new Error('Ankete en az 2 seçenek gir.');
  return {question,options};
}

/* ---------- öne çıkan hikâyeler ---------- */
const hlStore=new Map();
async function renderHighlights(boxId,uid){
  const box=$(boxId);if(!box)return;
  const own=uid===user.id;
  const {data}=await sb.from('highlights').select('id,user_id,title,highlight_items(media_id,media_assets(object_path,media_type))').eq('user_id',uid).order('created_at',{ascending:true});
  const {data:au}=await sb.from('profiles').select('username').eq('id',uid).maybeSingle();
  const items=await Promise.all((data||[]).map(async h=>{
    hlStore.set(h.id,{id:h.id,user_id:h.user_id,title:h.title,author:au});
    const m=(h.highlight_items||[]).find(i=>i.media_assets)?.media_assets;
    return {h,m,url:m?await signed(m.object_path):null};
  }));
  const shown=items.filter(x=>own||x.url);
  box.innerHTML=(own?`<button class="hl add" onclick="newHighlight()"><span class="ring">${ic('plus')}</span><small>Yeni</small></button>`:'')
    +shown.map(({h,m,url})=>`<button class="hl" data-id="${h.id}" onclick="viewHighlight(this.dataset.id)"><span class="ring">${url?(m.media_type==='video'?`<video src="${url}#t=0.1" muted playsinline preload="metadata"></video>`:`<img src="${url}" alt="">`):ic('star')}</span><small>${esc(h.title)}</small></button>`).join('');
  box.classList.toggle('hidden',!own&&!shown.length);
}
window.viewHighlight=async id=>{
  const h=hlStore.get(id);if(!h)return;
  const {data}=await sb.from('highlight_items').select('media_id,caption,story_created_at,media_assets(object_path,media_type)').eq('highlight_id',id).order('story_created_at',{ascending:true});
  const items=[];
  for(const it of data||[]){if(!it.media_assets)continue;const url=await signed(it.media_assets.object_path);if(url)items.push({...it,url,id:it.media_id,user_id:h.user_id,author:h.author,created_at:it.story_created_at,hl:h})}
  if(!items.length){
    if(h.user_id===user.id){hlManage(id,null);return}
    toastErr('Bu koleksiyonda görüntülenecek hikâye yok.');return
  }
  closeSheet();sv.list=items;sv.i=0;$('storyViewer').classList.add('show');showStory();
};
let hlPick=new Map(),hlArchive=[];
window.newHighlight=async(preStoryId=null)=>{
  if(preStoryId)pauseStory();
  openSheet(`<h2 class="sheet-title">Öne çıkan oluştur</h2><p class="sheet-sub">Seçtiğin hikâyeler profilinde kalıcı olarak durur.</p><input class="input" id="hlTitle" maxlength="24" placeholder="Koleksiyon adı (ör. Yayla)" autocomplete="off"><div class="hl-pick" id="hlGrid"><div class="skel" style="height:110px;grid-column:1/-1"></div></div><div class="sheet-actions"><button class="btn" onclick="${preStoryId?'resumeStory()':'closeSheet()'}">Vazgeç</button><button class="btn primary" id="hlGo" onclick="createHighlight()">Oluştur</button></div>`);
  const {data,error}=await sb.rpc('yg_my_stories');
  hlArchive=(data||[]).filter(x=>x.visibility!=='close_friends');
  hlPick=new Map();
  const urls=await Promise.all(hlArchive.map(x=>signed(x.object_path)));
  if(!$('hlGrid'))return;
  if(preStoryId){const x=hlArchive.find(a=>a.id===preStoryId);if(x)hlPick.set(x.media_id,x)}
  $('hlGrid').innerHTML=hlArchive.map((x,i)=>`<button class="${hlPick.has(x.media_id)?'on':''}" data-i="${i}" onclick="hlToggle(this)">${x.media_type==='video'?`<video src="${urls[i]}#t=0.1" muted playsinline preload="metadata"></video>`:`<img src="${urls[i]}" alt="">`}<span>${new Date(x.created_at).toLocaleDateString('tr-TR',{day:'numeric',month:'short'})}</span>${ic('ok')}</button>`).join('')||`<div class="empty" style="grid-column:1/-1">${ic('camera')}<b>${error?'Yüklenemedi':'Henüz hikâyen yok'}</b>${error?esc(error.message):'Önce bir hikâye paylaş.'}</div>`;
};
window.hlToggle=b=>{const x=hlArchive[+b.dataset.i];if(hlPick.has(x.media_id))hlPick.delete(x.media_id);else hlPick.set(x.media_id,x);b.classList.toggle('on')};
const hlRows=(hid,list)=>list.map(x=>({highlight_id:hid,media_id:x.media_id,caption:x.caption,story_created_at:x.created_at}));
window.createHighlight=async()=>{
  const title=$('hlTitle').value.trim();
  if(!title){toastErr('Koleksiyona bir ad ver.');return}
  if(!hlPick.size){toastErr('En az bir hikâye seç.');return}
  $('hlGo').disabled=true;
  const {data,error}=await sb.from('highlights').insert({user_id:user.id,title}).select().single();
  if(error){toastErr(error.message);$('hlGo').disabled=false;return}
  const {error:e2}=await sb.from('highlight_items').insert(hlRows(data.id,[...hlPick.values()]));
  if(e2){await sb.from('highlights').delete().eq('id',data.id);toastErr(e2.message);$('hlGo').disabled=false;return}
  closeSheet();if($('storyViewer').classList.contains('show'))showStory();
  toast('Öne çıkanlara eklendi');renderHighlights('myHL',user.id);
};
window.addToHighlight=async storyId=>{
  pauseStory();
  const {data}=await sb.from('highlights').select('id,title').eq('user_id',user.id).order('created_at',{ascending:true});
  if(!data?.length){newHighlight(storyId);return}
  openSheet(`<h2 class="sheet-title">Öne çıkar</h2><p class="sheet-sub">Hikâyeyi hangi koleksiyona ekleyelim?</p><div class="menu">${data.map(h=>`<button class="menu-item" data-h="${h.id}" onclick="hlAdd(this.dataset.h)"><span class="ico">${ic('star')}</span><div><b>${esc(h.title)}</b></div></button>`).join('')}<button class="menu-item acc" onclick="newHighlight('${storyId}')"><span class="ico">${ic('plus')}</span><div><b>Yeni koleksiyon</b></div></button></div><div class="sheet-actions"><button class="btn" onclick="resumeStory()">Vazgeç</button></div>`);
};
window.hlAdd=async hid=>{
  const s=sv.list[sv.i];if(!s)return;
  const {error}=await sb.from('highlight_items').insert(hlRows(hid,[s]));
  if(error&&error.code!=='23505'){toastErr(error.message);return}
  toast(error?'Zaten bu koleksiyonda':'Öne çıkanlara eklendi');resumeStory();renderHighlights('myHL',user.id);
};
window.hlManage=(hid,mediaId)=>{
  pauseStory();const h=hlStore.get(hid);
  openSheet(`<h2 class="sheet-title">${esc(h?.title||'Koleksiyon')}</h2><div class="menu">${mediaId?`<button class="menu-item" onclick="hlRemove('${hid}','${mediaId}')"><span class="ico">${ic('close')}</span><div><b>Bu hikâyeyi çıkar</b><small>Koleksiyonun geri kalanı durur</small></div></button>`:''}<button class="menu-item red" onclick="hlDelete('${hid}')"><span class="ico">${ic('trash')}</span><div><b>Koleksiyonu sil</b><small>Profilinden kaldırılır</small></div></button></div>`);
};
window.hlRemove=async(hid,mid)=>{
  const {error}=await sb.from('highlight_items').delete().eq('highlight_id',hid).eq('media_id',mid);
  if(error){toastErr(error.message);return}
  closeSheet();closeStory();toast('Hikâye çıkarıldı');renderHighlights('myHL',user.id);
};
window.hlDelete=async hid=>{
  const {error}=await sb.from('highlights').delete().eq('id',hid);
  if(error){toastErr(error.message);return}
  closeSheet();closeStory();toast('Koleksiyon silindi');renderHighlights('myHL',user.id);
};

/* ---------- yakın arkadaşlar ---------- */
let cfSet=new Set();
window.openCloseFriends=async()=>{
  openSheet(`<h2 class="sheet-title">Yakın arkadaşlar</h2><p class="sheet-sub">“Yakın arkadaşlar” hikâyelerini yalnızca seçtiklerin görür. Listeyi sadece sen görürsün.</p><div class="pk-list" id="cfList"><div class="skel" style="height:56px"></div></div><div class="sheet-actions"><button class="btn primary" onclick="closeSheet();loadStories()">Tamam</button></div>`);
  const [cf,f1,f2]=await Promise.all([
    sb.from('close_friends').select('friend_id').eq('owner_id',user.id),
    sb.from('follows').select('following_id').eq('follower_id',user.id),
    sb.from('follows').select('follower_id').eq('following_id',user.id)]);
  if(!$('cfList'))return;
  if(cf.error){$('cfList').innerHTML=`<div class="empty">${esc(cf.error.message)}</div>`;return}
  cfSet=new Set((cf.data||[]).map(r=>r.friend_id));
  const ids=[...new Set([...cfSet,...(f1.data||[]).map(r=>r.following_id),...(f2.data||[]).map(r=>r.follower_id)])].filter(x=>x&&x!==user.id&&!blockedIds.has(x));
  const {data:ps}=ids.length?await sb.from('profiles').select('id,username,display_name').in('id',ids):{data:[]};
  $('cfList').innerHTML=(ps||[]).sort((a,b)=>cfSet.has(b.id)-cfSet.has(a.id)).map(p=>`<div class="userrow">${avatar(p.username,46)}<div class="who" style="flex:1;min-width:0"><b>@${esc(p.username)}</b><small style="display:block">${esc(p.display_name||'')}</small></div><button class="btn sm cf-btn ${cfSet.has(p.id)?'on':''}" data-id="${p.id}" onclick="cfToggle(this)">${cfSet.has(p.id)?'★ Listede':'Ekle'}</button></div>`).join('')||`<div class="empty">${ic('users')}<b>Listeye eklenecek kimse yok</b>Önce birilerini takip et.</div>`;
};
window.cfToggle=async b=>{
  const id=b.dataset.id,on=cfSet.has(id);b.disabled=true;
  const {error}=on?await sb.from('close_friends').delete().eq('owner_id',user.id).eq('friend_id',id):await sb.from('close_friends').insert({owner_id:user.id,friend_id:id});
  b.disabled=false;
  if(error&&error.code!=='23505'){toastErr(error.message);return}
  if(on)cfSet.delete(id);else cfSet.add(id);
  b.classList.toggle('on',!on);b.textContent=on?'Ekle':'★ Listede';
};

/* ---------- sabitleme ve arşiv ---------- */
async function patchPost(id,patch){
  const {data,error}=await sb.from('posts').update(patch).eq('id',id).eq('user_id',user.id).select('id');
  if(error||!data?.length){toastErr(error?.message||'İşlem yapılamadı.');return false}
  Object.assign(postStore.get(id)||{},patch);return true;
}
window.togglePinPost=async id=>{
  const p=postStore.get(id);if(!p)return;const pin=!p.pinned_at;
  if(!await patchPost(id,{pinned_at:pin?new Date().toISOString():null}))return;
  closeSheet();toast(pin?'Profiline sabitlendi':'Sabitleme kaldırıldı');renderProfTab();
};
window.toggleArchive=async id=>{
  const p=postStore.get(id);if(!p)return;const arch=!p.archived_at;
  if(!await patchPost(id,arch?{archived_at:new Date().toISOString(),pinned_at:null}:{archived_at:null}))return;
  closeSheet();closeStory();toast(arch?'Arşivlendi':'Arşivden çıkarıldı');
  await loadFeed();renderProfTab();
};
window.openArchive=async()=>{
  openSheet(`<div class="sheet-pad"><h2 class="sheet-title">Arşiv</h2><p class="sheet-sub" id="arSub">Yalnızca sen görürsün.</p><div class="mosaic plain" id="arGrid"><div class="skel" style="height:110px;grid-column:1/-1"></div></div></div>`,{tall:true});
  const {data,error}=await sb.from('posts').select(POST_SEL).eq('user_id',user.id).not('archived_at','is',null).order('archived_at',{ascending:false});
  const rows=data||[];await Promise.all([signedBatch(rows),loadPolls('post_id',rows.map(p=>p.id))]);rows.forEach(p=>postStore.set(p.id,p));
  if(!$('arGrid'))return;
  $('arGrid').innerHTML=rows.map(tileHtml).join('')||`<div class="empty" style="grid-column:1/-1">${ic('archive')}<b>${error?'Yüklenemedi':'Arşivin boş'}</b>${error?esc(error.message):'Bir gönderinin ⋯ menüsünden “Arşivle” diyebilirsin.'}</div>`;
};

/* ---------- sohbeti sessize alma ---------- */
const mutedRooms=new Set();
async function loadMutes(){try{const {data}=await sb.from('chat_mutes').select('room_id').eq('user_id',user.id);mutedRooms.clear();(data||[]).forEach(r=>mutedRooms.add(r.room_id))}catch{}}
window.toggleMute=async()=>{
  const room=activeRoom,on=mutedRooms.has(room);
  const {error}=on?await sb.from('chat_mutes').delete().eq('user_id',user.id).eq('room_id',room):await sb.from('chat_mutes').insert({user_id:user.id,room_id:room});
  if(error&&error.code!=='23505'){toastErr(error.message);return}
  if(on)mutedRooms.delete(room);else mutedRooms.add(room);
  closeSheet();toast(on?'Bildirimler açıldı':'Sohbet sessize alındı');
};

/* ---------- kaybolan mesajlar ---------- */
const DIS={3600:'1 saat',86400:'24 saat',604800:'7 gün'},DIS_SHORT={3600:'1 sa',86400:'24 sa',604800:'7 g'};
let activeDisappear=null,msgLimit=150;
const isExpired=m=>!!m.expires_at&&new Date(m.expires_at)<=new Date();
async function purgeExpired(){
  try{const {data}=await sb.rpc('yg_purge_expired');const paths=(Array.isArray(data)?data:[]).filter(x=>typeof x==='string');if(paths.length)await sb.storage.from(BUCKET).remove(paths)}catch(e){console.warn('temizlik',e)}
}
window.disappearSheet=()=>{
  const opts=[[null,'Kapalı'],[3600,'1 saat'],[86400,'24 saat'],[604800,'7 gün']];
  openSheet(`<h2 class="sheet-title">Kaybolan mesajlar</h2><p class="sheet-sub">Bundan sonra gönderilen mesajlar seçtiğin süre dolunca herkesten silinir. Eski mesajlar etkilenmez.${isGroup()?' Grupta bunu yalnızca yöneticiler değiştirebilir.':''}</p><div class="menu">${opts.map(([v,l])=>`<button class="menu-item ${activeDisappear===v?'acc':''}" onclick="setDisappear(${v})"><span class="ico">${ic(v?'timer':'close')}</span><div><b>${l}</b></div></button>`).join('')}</div>`);
};
window.setDisappear=async secs=>{
  const {error}=await sb.rpc('yg_set_disappear',{p_room:activeRoom,p_secs:secs});
  if(error){toastErr(error.message);return}
  activeDisappear=secs;renderStatus();closeSheet();toast(secs?'Yeni mesajlar '+DIS[secs]+' sonra kaybolacak':'Kaybolan mesajlar kapatıldı');
};
setInterval(()=>{if(activeRoom&&lastRows.some(isExpired))loadMessages(true)},10000);

/* ---------- sohbette arama (mesajlar şifreli olduğu için arama cihazda yapılır) ---------- */
let findRows=[];
window.chatSearch=async()=>{
  openSheet(`<h2 class="sheet-title">Sohbette ara</h2><div class="searchbar">${ic('search')}<input class="input" id="csInput" placeholder="Kelime yaz…" autocomplete="off"></div><div class="find-list" id="csList"><div class="muted">Mesajlar bu cihazda çözülüyor…</div></div>`);
  const room=activeRoom,key=roomAesKey;findRows=[];
  const inp=$('csInput');
  const paint=()=>{
    const box=$('csList');if(!box)return;
    const low=t=>t.toLocaleLowerCase('tr'),q=low(inp.value.trim());
    if(q.length<2){box.innerHTML=`<div class="muted">En az 2 harf yaz.</div>`;return}
    const hits=findRows.filter(r=>low(r.text).includes(q)).slice(0,60);
    box.innerHTML=hits.map(r=>{
      const at=low(r.text).indexOf(q),from=Math.max(0,at-30),who=r.sender_id===user.id?'Sen':'@'+(memberInfo.get(r.sender_id)?.username||'üye');
      return `<button class="find" data-id="${r.id}" onclick="jumpToMsg(this.dataset.id)"><span><b>${esc(who)}</b><time>${listTime(r.created_at)}</time></span><p>${from?'…':''}${esc(r.text.slice(from,at))}<mark>${esc(r.text.slice(at,at+q.length))}</mark>${esc(r.text.slice(at+q.length,at+q.length+60))}</p></button>`;
    }).join('')||`<div class="muted">Sonuç yok.</div>`;
  };
  if(!key){$('csList').innerHTML=`<div class="muted">Şifreleme anahtarı hazır değil.</div>`;return}
  const {data}=await sb.from('chat_messages').select('id,sender_id,ciphertext,nonce,created_at,deleted_at,expires_at').eq('room_id',room).order('created_at',{ascending:false}).limit(1000);
  for(const m of data||[]){
    if(m.deleted_at||hiddenSet.has(m.id)||isExpired(m))continue;
    const d=await decryptText(m,key);if(d.err)continue;
    const text=parsePayload(d.text).text;if(text)findRows.push({...m,text});
  }
  inp.addEventListener('input',paint);paint();inp.focus();
};
window.jumpToMsg=async id=>{
  closeSheet();
  const find=()=>document.querySelector(`#chatMessages .b[data-id="${id}"]`);
  let el=find();
  if(!el){msgLimit=1000;await loadMessages(true);el=find()}
  if(!el){toastErr('Mesaj bulunamadı.');return}
  el.scrollIntoView({block:'center'});el.classList.add('found');setTimeout(()=>el.classList.remove('found'),2200);
};

/* ============================================================
   v7: albüm, fotoğraf düzenleyici, soru kutusu, klasör, yıldız/iletme,
   belge/konum, sohbet arşivi, namaz vakitleri, onaylar, ayarlar, afiş
   ============================================================ */

/* ---------- albüm ---------- */
function carousel(p){
  const ms=p.media_assets;
  return `<div class="carousel"><div class="ctrack" onscroll="carScroll(this)">${ms.map(m=>{const u=urlCache.get(m.object_path)||'';return m.media_type==='video'?`<video src="${u}" controls playsinline preload="metadata"></video>`:`<img src="${u}" alt="" loading="lazy">`}).join('')}</div><span class="ccount">1/${ms.length}</span><div class="cdots">${ms.map((_,i)=>`<i class="${i?'':'on'}"></i>`).join('')}</div></div>`;
}
window.carScroll=t=>{const i=Math.round(t.scrollLeft/t.clientWidth),box=t.parentElement;box.querySelector('.ccount').textContent=(i+1)+'/'+t.children.length;box.querySelectorAll('.cdots i').forEach((d,k)=>d.classList.toggle('on',k===i))};

/* ---------- fotoğraf filtreleri ve yazı (piksel hesabıyla; iOS'ta da çalışır) ---------- */
let picks=[],edIdx=0,edBase=null;
const FILTERS={none:['Orijinal'],vivid:['Canlı',1.35,1.1,0,0,0,0],warm:['Sıcak',1.1,1,4,18,4,-16],cool:['Soğuk',1.05,1,0,-14,0,20],mono:['Siyah beyaz',0,1.1,0,0,0,0],retro:['Nostalji',.15,.95,6,32,12,-14],fade:['Soluk',.8,.8,26,0,0,0],drama:['Dramatik',.9,1.45,-8,0,0,0]};
function applyFilter(ctx,w,h,key){
  const f=FILTERS[key];if(!f||f.length<2)return;
  const [,sat,con,bri,tr,tg,tb]=f,img=ctx.getImageData(0,0,w,h),d=img.data;
  for(let i=0;i<d.length;i+=4){
    const l=d[i]*.299+d[i+1]*.587+d[i+2]*.114;
    d[i]=(l+(d[i]-l)*sat-128)*con+128+bri+tr;d[i+1]=(l+(d[i+1]-l)*sat-128)*con+128+bri+tg;d[i+2]=(l+(d[i+2]-l)*sat-128)*con+128+bri+tb;
  }
  ctx.putImageData(img,0,0);
}
function drawText(ctx,w,h,p){
  if(!p.text)return;
  let size=Math.round(w*.075);const font=()=>`800 ${size}px -apple-system,system-ui,sans-serif`;
  ctx.font=font();while(ctx.measureText(p.text).width>w*.92&&size>12){size-=2;ctx.font=font()}
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineJoin='round';ctx.lineWidth=size*.16;
  ctx.strokeStyle=p.color==='#111111'?'rgba(255,255,255,.85)':'rgba(0,0,0,.55)';ctx.fillStyle=p.color;
  ctx.strokeText(p.text,p.x*w,p.y*h);ctx.fillText(p.text,p.x*w,p.y*h);
}
const loadImg=url=>new Promise((res,rej)=>{const i=new Image();i.onload=()=>res(i);i.onerror=()=>rej(new Error('Fotoğraf açılamadı.'));i.src=url});
function scaled(img,max){const k=Math.min(1,max/Math.max(img.width,img.height)),c=document.createElement('canvas');c.width=Math.round(img.width*k);c.height=Math.round(img.height*k);c.getContext('2d').drawImage(img,0,0,c.width,c.height);return c}
const edited=p=>p.filter!=='none'||!!p.text;
async function renderPick(p){
  if(!edited(p)||!p.file.type.startsWith('image/'))return p.file;
  const c=scaled(await loadImg(p.url),1920),ctx=c.getContext('2d');
  applyFilter(ctx,c.width,c.height,p.filter);drawText(ctx,c.width,c.height,p);
  const blob=await new Promise(r=>c.toBlob(r,'image/jpeg',.9));
  return new File([blob],'foto.jpg',{type:'image/jpeg'});
}
function paintPicks(){
  if(!picks.length){clearPick();return}
  const one=picks.length===1;
  msg('fileName',one?`${picks[0].file.name} · ${(picks[0].file.size/1048576).toFixed(1)} MB`:`${picks.length} dosya seçildi`);
  $('preview').innerHTML=`<div class="picks ${one?'one':''}">${picks.map((p,i)=>`<div class="pk">${p.file.type.startsWith('video/')?`<video src="${p.url}" muted playsinline ${one?'controls':''}></video>`:`<img src="${p.url}" alt="">${p.file.type==='image/gif'?'':`<button class="ed-btn" onclick="editPick(${i})">${ic('edit','sm')}${edited(p)?'Düzenlendi':'Filtre ve yazı'}</button>`}`}<button class="x" onclick="removePick(${i})" aria-label="Kaldır">${ic('close','sm')}</button></div>`).join('')}</div>`;
  $('preview').classList.add('on');
}
window.removePick=i=>{URL.revokeObjectURL(picks[i].url);picks.splice(i,1);if(!picks.length)$('mediaFile').value='';paintPicks()};
window.editPick=async i=>{
  edIdx=i;const p=picks[i];
  openSheet(`<h2 class="sheet-title">Düzenle</h2><div class="ed-wrap"><canvas id="edCanvas"></canvas></div><div class="chips ed-filters">${Object.entries(FILTERS).map(([k,f])=>`<button class="chip ${p.filter===k?'on':''}" data-k="${k}" onclick="edFilter(this)">${f[0]}</button>`).join('')}</div><input class="input" id="edText" maxlength="60" placeholder="Fotoğrafa yazı ekle (yerini dokunarak seç)" autocomplete="off" value="${esc(p.text)}"><div class="ed-colors">${['#ffffff','#111111','#e30a17','#ffd166','#2ebeaa'].map(c=>`<button style="background:${c}" class="${p.color===c?'on':''}" data-c="${c}" onclick="edColor(this)" aria-label="Yazı rengi"></button>`).join('')}</div><div class="sheet-actions"><button class="btn primary" onclick="closeSheet();paintPicks2()">Tamam</button></div>`);
  edBase=scaled(await loadImg(p.url),900);const cv=$('edCanvas');if(!cv)return;cv.width=edBase.width;cv.height=edBase.height;edPaint();
  $('edText').addEventListener('input',e=>{p.text=e.target.value.trim();edPaint()});
  const move=e=>{const r=cv.getBoundingClientRect();p.x=Math.max(.05,Math.min(.95,(e.clientX-r.left)/r.width));p.y=Math.max(.05,Math.min(.95,(e.clientY-r.top)/r.height));edPaint()};
  cv.addEventListener('pointerdown',e=>{cv.setPointerCapture(e.pointerId);move(e)});cv.addEventListener('pointermove',e=>{if(e.buttons)move(e)});
};
let edCache={};
function edPaint(){
  const cv=$('edCanvas'),p=picks[edIdx];if(!cv||!p||!edBase)return;
  const key=p.url+p.filter;
  if(edCache.key!==key){const c=document.createElement('canvas');c.width=edBase.width;c.height=edBase.height;const x=c.getContext('2d');x.drawImage(edBase,0,0);applyFilter(x,c.width,c.height,p.filter);edCache={key,c}}
  const ctx=cv.getContext('2d');ctx.drawImage(edCache.c,0,0);drawText(ctx,cv.width,cv.height,p);
}
window.paintPicks2=paintPicks;
window.edFilter=b=>{picks[edIdx].filter=b.dataset.k;b.parentElement.querySelectorAll('.chip').forEach(c=>c.classList.toggle('on',c===b));edPaint()};
window.edColor=b=>{picks[edIdx].color=b.dataset.c;b.parentElement.querySelectorAll('button').forEach(c=>c.classList.toggle('on',c===b));edPaint()};

/* ---------- soru kutusu ---------- */
const storyAsks=new Map();
async function loadAsks(ids){if(!ids.length)return;try{const {data}=await sb.from('story_questions').select('story_id,prompt').in('story_id',ids);for(const q of data||[])storyAsks.set(q.story_id,q.prompt)}catch{}}
function setAsk(on){$('askPrompt').classList.toggle('hidden',!on);$('askToggle').classList.toggle('on',on);$('askToggle').querySelector('span').textContent=on?'Soru kutusunu kaldır':'Soru kutusu ekle';if(!on)$('askPrompt').value=''}
window.toggleAsk=()=>setAsk($('askPrompt').classList.contains('hidden'));
function readAsk(){return $('askPrompt').classList.contains('hidden')?null:$('askPrompt').value.trim()||'Bana bir şey sor'}
function askHtml(s,prompt,own){
  return `<div class="vask"><b>${esc(prompt)}</b>${own?`<button class="btn sm primary" onclick="showAnswers('${s.id}')">Cevapları gör</button>`:`<input class="input" id="askInput" maxlength="200" placeholder="Cevabını yaz…" autocomplete="off"><button class="btn sm primary" onclick="sendAnswer('${s.id}')">Gönder</button>`}</div>`;
}
window.sendAnswer=async id=>{
  const answer=$('askInput').value.trim();if(!answer)return;
  const {error}=await sb.from('story_answers').insert({story_id:id,user_id:user.id,answer});
  if(error){toastErr(error.message.includes('row-level')?'Bu hikâyeye daha fazla cevap yazamazsın.':error.message);return}
  $('askInput').value='';$('askInput').blur();toast('Cevabın gönderildi');showStory();
};
window.showAnswers=async id=>{
  pauseStory();
  const {data,error}=await sb.from('story_answers').select('answer,user_id,created_at').eq('story_id',id).order('created_at',{ascending:false});
  const ids=[...new Set((data||[]).map(a=>a.user_id))];
  const {data:ps}=ids.length?await sb.from('profiles').select('id,username').in('id',ids):{data:[]};
  const pm=Object.fromEntries((ps||[]).map(p=>[p.id,p.username]));
  openSheet(`<h2 class="sheet-title">Cevaplar</h2><p class="sheet-sub">Bunları yalnızca sen görürsün.</p>${(data||[]).map(a=>`<div class="userrow">${avatar(pm[a.user_id],40)}<div style="flex:1;min-width:0"><b>@${esc(pm[a.user_id]||'kullanıcı')}</b><div style="overflow-wrap:anywhere">${esc(a.answer)}</div><small>${timeAgo(a.created_at)}</small></div></div>`).join('')||`<div class="empty"><b>${error?esc(error.message):'Henüz cevap yok'}</b></div>`}<div class="sheet-actions"><button class="btn primary" onclick="resumeStory()">Tamam</button></div>`);
};

/* ---------- takip istekleri ---------- */
async function followRequestsHtml(){
  const {data}=await sb.from('follow_requests').select('requester_id,created_at').eq('target_id',user.id).order('created_at',{ascending:false});
  if(!data?.length)return '';
  const {data:ps}=await sb.from('profiles').select('id,username').in('id',data.map(r=>r.requester_id));
  const pm=Object.fromEntries((ps||[]).map(p=>[p.id,p.username]));
  return `<div class="sub-title">Takip istekleri</div>`+data.map(r=>`<div class="notif new">${avatar(pm[r.requester_id],44)}<span class="txt"><b>@${esc(pm[r.requester_id]||'kullanıcı')}</b></span><button class="btn sm primary" data-id="${r.requester_id}" onclick="answerFollow(this.dataset.id,true)">Onayla</button><button class="btn sm" data-id="${r.requester_id}" onclick="answerFollow(this.dataset.id,false)">Sil</button></div>`).join('')+`<div class="sub-title">Bildirimler</div>`;
}
window.answerFollow=async(id,ok)=>{
  const {error}=await sb.rpc('yg_follow_answer',{p_requester:id,p_accept:ok});
  if(error){toastErr(error.message);return}
  toast(ok?'Takip isteği onaylandı':'İstek silindi');loadNotices();loadProfile();
};

/* ---------- kaydedilen klasörleri ---------- */
window.pickFolder=async id=>{
  const {data}=await sb.from('saved_posts').select('post_id,folder').eq('user_id',user.id);
  const folders=[...new Set((data||[]).map(r=>r.folder).filter(Boolean))];
  openSheet(`<h2 class="sheet-title">Klasöre kaydet</h2><div class="chips">${folders.map(f=>`<button class="chip" data-f="${esc(f)}" onclick="saveToFolder('${id}',this.dataset.f)">${esc(f)}</button>`).join('')}</div><input class="input" id="folderName" maxlength="24" placeholder="Yeni klasör adı (ör. Tarifler)" autocomplete="off"><div class="sheet-actions"><button class="btn" onclick="saveToFolder('${id}','')">Klasörsüz</button><button class="btn primary" onclick="saveToFolder('${id}',document.getElementById('folderName').value.trim())">Kaydet</button></div>`);
};
window.saveToFolder=async(id,folder)=>{
  const f=folder||null;
  let {error}=await sb.from('saved_posts').insert({post_id:id,user_id:user.id,folder:f});
  if(error?.code==='23505')({error}=await sb.from('saved_posts').update({folder:f}).eq('post_id',id).eq('user_id',user.id));
  if(error){toastErr(error.message);return}
  savedSet.add(id);paintReaction(id);closeSheet();toast(f?`“${f}” klasörüne kaydedildi`:'Kaydedildi');if(profTab==='saved')renderProfTab();
};

/* ---------- yıldızlı mesajlar ve iletme ---------- */
const starred=new Set();
async function loadStars(){try{const {data}=await sb.from('chat_starred').select('message_id').eq('user_id',user.id);starred.clear();(data||[]).forEach(r=>starred.add(r.message_id))}catch{}}
window.toggleStar=async id=>{
  const on=starred.has(id);closeSheet();
  const {error}=on?await sb.from('chat_starred').delete().eq('user_id',user.id).eq('message_id',id):await sb.from('chat_starred').insert({user_id:user.id,message_id:id,room_id:activeRoom});
  if(error&&error.code!=='23505'){toastErr(error.message);return}
  if(on)starred.delete(id);else starred.add(id);renderMessages(lastRows,false);toast(on?'Yıldız kaldırıldı':'Yıldızlandı');
};
window.openStarred=async(roomId=null)=>{
  openSheet(`<h2 class="sheet-title">Yıldızlı mesajlar</h2><div class="find-list" id="stList"><div class="muted">Açılıyor…</div></div>`);
  let q=sb.from('chat_starred').select('message_id,room_id').eq('user_id',user.id);if(roomId)q=q.eq('room_id',roomId);
  const {data:st}=await q.order('created_at',{ascending:false}).limit(100);
  const rows=st||[],ids=rows.map(r=>r.message_id);
  const {data:ms}=ids.length?await sb.from('chat_messages').select('id,room_id,sender_id,ciphertext,nonce,created_at,deleted_at,expires_at').in('id',ids):{data:[]};
  const rids=[...new Set(rows.map(r=>r.room_id))];
  const [{data:rooms},{data:members}]=rids.length?await Promise.all([sb.from('chat_rooms').select('id,room_type').in('id',rids),sb.from('chat_members').select('room_id,user_id').in('room_id',rids)]):[{data:[]},{data:[]}];
  const out=[];
  for(const m of ms||[]){
    if(m.deleted_at||hiddenSet.has(m.id)||isExpired(m)||(lockedRooms.has(m.room_id)&&!unlockedRooms.has(m.room_id)))continue;
    try{const type=(rooms||[]).find(r=>r.id===m.room_id)?.room_type,peer=(members||[]).find(x=>x.room_id===m.room_id&&x.user_id!==user.id)?.user_id;
      const c=await roomCrypto(type,peer,m.room_id),d=await decryptText(m,c.key);if(d.err)continue;
      out.push({...m,text:previewOf(parsePayload(d.text))||'Mesaj'})}catch{}
  }
  if(!$('stList'))return;
  $('stList').innerHTML=out.map(m=>`<button class="find" data-r="${m.room_id}" data-id="${m.id}" onclick="openStar(this.dataset.r,this.dataset.id)"><span><b>${m.sender_id===user.id?'Sen':'Gelen'}</b><time>${listTime(m.created_at)}</time></span><p>${esc(m.text.slice(0,140))}</p></button>`).join('')||`<div class="muted">Henüz yıldızlı mesaj yok. Bir mesaja dokun → Yıldızla.</div>`;
};
window.openStar=async(roomId,id)=>{closeSheet();if(activeRoom!==roomId){go('dm');await openRoom(roomId)}await jumpToMsg(id)};
window.forwardMsg=async id=>{
  openSheet(`<h2 class="sheet-title">İlet</h2><div id="fwdRooms"><div class="skel" style="height:50px"></div></div>`);
  const {data}=await sb.from('chat_members').select('room_id,chat_rooms(room_type,title)').eq('user_id',user.id);
  const rooms=(data||[]).filter(r=>r.room_id!==activeRoom);
  const {data:all}=rooms.length?await sb.from('chat_members').select('room_id,user_id').in('room_id',rooms.map(r=>r.room_id)):{data:[]};
  const {data:ps}=(all||[]).length?await sb.from('profiles').select('id,username').in('id',[...new Set(all.map(r=>r.user_id))]):{data:[]};
  const pm=Object.fromEntries((ps||[]).map(p=>[p.id,p.username]));
  if(!$('fwdRooms'))return;
  $('fwdRooms').innerHTML=rooms.map(r=>{const g=r.chat_rooms?.room_type==='group',peer=(all||[]).find(x=>x.room_id===r.room_id&&x.user_id!==user.id)?.user_id,name=g?r.chat_rooms.title:(pm[peer]||'Sohbet');
    return `<div class="userrow">${avatar(name,42)}<b style="flex:1">${esc(name)}</b><button class="btn sm primary" data-r="${r.room_id}" data-g="${g?1:0}" data-p="${peer||''}" onclick="forwardTo(this,'${id}')">Gönder</button></div>`}).join('')||`<div class="empty"><b>İletilecek başka sohbet yok</b></div>`;
};
window.forwardTo=async(btn,id)=>{
  const m=msgStore.get(id),srcKey=roomAesKey;if(!m||!srcKey)return;
  btn.disabled=true;btn.textContent='…';let path=null;
  try{
    const c=await roomCrypto(btn.dataset.g==='1'?'group':'direct',btn.dataset.p||null,btn.dataset.r);
    if(m.media){
      const url=await decryptMedia(m,srcKey),blob=await(await fetch(url)).blob();URL.revokeObjectURL(url);
      path=`${user.id}/dm/${crypto.randomUUID()}.enc`;
      const {error}=await sb.storage.from(BUCKET).upload(path,await encryptBlob(blob,c.key),{contentType:'application/octet-stream',cacheControl:'31536000'});if(error)throw error;
    }
    const enc=await encryptText(buildBody({text:m.text,media:m.media,post:m.post,loc:m.loc,fwd:true}),c.key);
    const {error}=await sb.from('chat_messages').insert({room_id:btn.dataset.r,sender_id:user.id,...(path?{media_path:path}:{}),...enc});
    if(error)throw error;
    btn.textContent='İletildi';
  }catch(e){if(path)sb.storage.from(BUCKET).remove([path]);toastErr('İletilemedi: '+e.message);btn.disabled=false;btn.textContent='Gönder'}
};

/* ---------- belge ve konum ---------- */
window.attachSheet=()=>{
  if(!roomAesKey){toastErr('Şifreleme hazır değil.');return}
  openSheet(`<h2 class="sheet-title">Ekle</h2><div class="menu"><button class="menu-item" onclick="closeSheet();document.getElementById('dmFile').click()"><span class="ico">${ic('image')}</span><div><b>Fotoğraf veya video</b></div></button><button class="menu-item" onclick="closeSheet();document.getElementById('docFile').click()"><span class="ico">${ic('clip')}</span><div><b>Belge</b><small>En fazla 40 MB, şifreli gider</small></div></button><button class="menu-item" onclick="sendLocation()"><span class="ico">${ic('pin')}</span><div><b>Konum</b><small>Şu anki yerini gönder</small></div></button></div>`);
};
window.docChosen=async input=>{
  const f=input.files?.[0];input.value='';if(!f)return;
  const ok=await askConfirm({title:'Belge gönderilsin mi?',text:f.name,ok:'Gönder'});if(!ok)return;
  try{toast('Gönderiliyor…');await sendMediaBlob(f,{k:'file',mt:f.type||'application/octet-stream',n:f.name.slice(0,120)});await loadMessages(true)}catch(e){toastErr(e.message)}
};
window.sendLocation=()=>{
  closeSheet();const room=activeRoom,key=roomAesKey;
  if(!navigator.geolocation){toastErr('Bu cihaz konum vermiyor.');return}
  navigator.geolocation.getCurrentPosition(async pos=>{
    const ok=await askConfirm({title:'Konumun gönderilsin mi?',text:'Bu sohbettekiler şu an bulunduğun yeri görecek.',ok:'Gönder'});if(!ok||room!==activeRoom)return;
    const enc=await encryptText(buildBody({text:'Konum',loc:{a:+pos.coords.latitude.toFixed(5),o:+pos.coords.longitude.toFixed(5)}}),key);
    const {error}=await sb.from('chat_messages').insert({room_id:room,sender_id:user.id,...enc});
    if(error)toastErr(error.message);else await loadMessages(true);
  },()=>toastErr('Konum izni verilmedi.'),{enableHighAccuracy:true,timeout:15000});
};

/* ---------- sohbet arşivi ---------- */
const archivedRooms=new Set();let showArchived='';
async function loadArchived(){try{const {data}=await sb.from('chat_archived').select('room_id').eq('user_id',user.id);archivedRooms.clear();(data||[]).forEach(r=>archivedRooms.add(r.room_id))}catch{}}
window.toggleArchivedList=k=>{showArchived=k;loadRooms()};
window.toggleChatArchive=async()=>{
  const room=activeRoom,on=archivedRooms.has(room);
  const {error}=on?await sb.from('chat_archived').delete().eq('user_id',user.id).eq('room_id',room):await sb.from('chat_archived').insert({user_id:user.id,room_id:room});
  if(error&&error.code!=='23505'){toastErr(error.message);return}
  if(on)archivedRooms.delete(room);else archivedRooms.add(room);
  closeSheet();toast(on?'Arşivden çıkarıldı':'Sohbet arşivlendi');if(!on)backToRooms();
};

/* ---------- namaz vakitleri (cihazda hesaplanır: Diyanet açıları ve temkin süreleri) ---------- */
const ILLER='Adana,37.00,35.32;Adıyaman,37.76,38.28;Afyonkarahisar,38.76,30.54;Ağrı,39.72,43.05;Aksaray,38.37,34.03;Amasya,40.65,35.83;Ankara,39.93,32.86;Antalya,36.89,30.71;Ardahan,41.11,42.70;Artvin,41.18,41.82;Aydın,37.85,27.85;Balıkesir,39.65,27.89;Bartın,41.64,32.34;Batman,37.89,41.13;Bayburt,40.26,40.23;Bilecik,40.14,29.98;Bingöl,38.88,40.50;Bitlis,38.40,42.11;Bolu,40.74,31.61;Burdur,37.72,30.29;Bursa,40.19,29.06;Çanakkale,40.15,26.41;Çankırı,40.60,33.62;Çorum,40.55,34.96;Denizli,37.78,29.09;Diyarbakır,37.91,40.24;Düzce,40.84,31.16;Edirne,41.68,26.56;Elazığ,38.68,39.22;Erzincan,39.75,39.49;Erzurum,39.90,41.27;Eskişehir,39.78,30.52;Gaziantep,37.07,37.38;Giresun,40.91,38.39;Gümüşhane,40.46,39.48;Hakkâri,37.58,43.74;Hatay,36.20,36.16;Iğdır,39.92,44.05;Isparta,37.76,30.55;İstanbul,41.01,28.98;İzmir,38.42,27.14;Kahramanmaraş,37.58,36.93;Karabük,41.20,32.62;Karaman,37.18,33.22;Kars,40.61,43.10;Kastamonu,41.38,33.78;Kayseri,38.73,35.48;Kilis,36.72,37.12;Kırıkkale,39.85,33.52;Kırklareli,41.73,27.22;Kırşehir,39.15,34.16;Kocaeli,40.77,29.94;Konya,37.87,32.48;Kütahya,39.42,29.98;Malatya,38.35,38.31;Manisa,38.62,27.43;Mardin,37.31,40.74;Mersin,36.81,34.64;Muğla,37.22,28.36;Muş,38.74,41.51;Nevşehir,38.62,34.71;Niğde,37.97,34.68;Ordu,40.98,37.88;Ordu / Mesudiye,40.46,37.77;Osmaniye,37.07,36.25;Rize,41.02,40.52;Sakarya,40.78,30.40;Samsun,41.29,36.33;Şanlıurfa,37.17,38.79;Siirt,37.93,41.94;Sinop,42.03,35.15;Sivas,39.75,37.02;Şırnak,37.52,42.46;Tekirdağ,40.98,27.51;Tokat,40.31,36.55;Trabzon,41.00,39.72;Tunceli,39.11,39.55;Uşak,38.68,29.41;Van,38.49,43.38;Yalova,40.65,29.27;Yozgat,39.82,34.81;Zonguldak,41.46,31.80'.split(';').map(x=>{const [n,a,o]=x.split(',');return {n,a:+a,o:+o}});
const VAKIT=['İmsak','Güneş','Öğle','İkindi','Akşam','Yatsı'];
function prayerTimes(date,lat,lon){ // dakika cinsinden, Türkiye saati (UTC+3)
  const R=Math.PI/180,jd=Math.floor(Date.UTC(date.y,date.m-1,date.d)/864e5)+2440587.5+.5-lon/360;
  const D=jd-2451545,g=(357.529+.98560028*D)*R,q=280.459+.98564736*D,L=(q+1.915*Math.sin(g)+.02*Math.sin(2*g))*R,e=(23.439-.00000036*D)*R;
  const ra=Math.atan2(Math.cos(e)*Math.sin(L),Math.cos(L))/R/15,dec=Math.asin(Math.sin(e)*Math.sin(L));
  const eqt=((q/15-ra)%24+36)%24-12,noon=12+3-lon/15-eqt;
  const hour=alt=>Math.acos(Math.max(-1,Math.min(1,(Math.sin(alt*R)-Math.sin(lat*R)*Math.sin(dec))/(Math.cos(lat*R)*Math.cos(dec)))))/R/15;
  const asr=Math.atan(1/(1+Math.tan(Math.abs(lat*R-dec))))/R;
  return [noon-hour(-18),noon-hour(-.833)-7/60,noon+5/60,noon+hour(asr)+4/60,noon+hour(-.833)+7/60,noon+hour(-17)].map(h=>Math.round(h*60));
}
const trNow=()=>{const t=new Date(Date.now()+3*36e5);return {y:t.getUTCFullYear(),m:t.getUTCMonth()+1,d:t.getUTCDate(),min:t.getUTCHours()*60+t.getUTCMinutes()}};
const hm=m=>String(Math.floor(m/60)%24).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
const getPlace=()=>{try{return JSON.parse(localStorage.getItem('yg-place'))}catch{return null}};
function renderPrayer(){
  const box=$('prayCard');let off=false;try{off=localStorage.getItem('yg-pray-off')==='1'}catch{}
  if(off){box.innerHTML='';return}
  const pl=getPlace()||ILLER.find(i=>i.n==='Ordu'),now=trNow(),t=prayerTimes(now,pl.a,pl.o);
  let next=t.findIndex(x=>x>now.min),label,left;
  if(next<0){const tm=new Date(Date.UTC(now.y,now.m-1,now.d+1));label=VAKIT[0];left=prayerTimes({y:tm.getUTCFullYear(),m:tm.getUTCMonth()+1,d:tm.getUTCDate()},pl.a,pl.o)[0]+1440-now.min}
  else{label=VAKIT[next];left=t[next]-now.min}
  box.innerHTML=`<div class="pray"><div class="pray-top"><button onclick="placeSheet()">${ic('pin','sm')}${esc(pl.n)}</button><span>${label} vaktine <b>${left>=60?Math.floor(left/60)+' sa ':''}${left%60} dk</b></span></div><div class="pray-row">${t.map((m,i)=>`<div class="${i===next?'on':''}"><small>${VAKIT[i]}</small><b>${hm(m)}</b></div>`).join('')}</div></div>`;
}
setInterval(()=>{if(user&&bootDone)renderPrayer()},30000);
window.placeSheet=()=>{
  const cur=getPlace()?.n||'Ordu';
  openSheet(`<h2 class="sheet-title">Namaz vakitleri</h2><p class="sheet-sub">Vakitler cihazında hesaplanır; Diyanet takviminden 1-2 dakika sapabilir.</p><select class="input" id="ilSel">${ILLER.map(i=>`<option ${i.n===cur?'selected':''}>${i.n}</option>`).join('')}</select><div class="sheet-actions"><button class="btn" onclick="useMyPlace()">Konumumu kullan</button><button class="btn primary" onclick="setPlace()">Kaydet</button></div><div class="sheet-actions"><button class="btn" onclick="prayToggle()">Kartı gizle / göster</button></div>`);
};
function storePlace(p){try{localStorage.setItem('yg-place',JSON.stringify(p));localStorage.removeItem('yg-pray-off')}catch{}closeSheet();renderPrayer()}
window.setPlace=()=>storePlace(ILLER.find(i=>i.n===$('ilSel').value));
window.useMyPlace=()=>navigator.geolocation?.getCurrentPosition(p=>storePlace({n:'Konumum',a:p.coords.latitude,o:p.coords.longitude}),()=>toastErr('Konum izni verilmedi.'));
window.prayToggle=()=>{try{localStorage.getItem('yg-pray-off')?localStorage.removeItem('yg-pray-off'):localStorage.setItem('yg-pray-off','1')}catch{}closeSheet();renderPrayer()};

/* ---------- ayarlar ---------- */
window.openSettings=async()=>{
  await refreshMe();
  const {data:me}=await sb.from('profiles').select('is_private').eq('id',user.id).single();
  const row=(icon,color,label,fn,extra='')=>`<button class="set-row" onclick="${fn}"><span class="sico" style="background:${color}">${ic(icon,'sm')}</span><b>${label}</b>${extra||'<span class="chev">›</span>'}</button>`;
  const adm=ME.admin?row('shield','#e30a17','Yönetici paneli','openAdmin()'):ME.admin_request==='pending'?row('shield','#8e8e93','Yönetici isteğin onay bekliyor','closeSheet()'):row('shield','#8e8e93','Yönetici erişimi iste','requestAdmin()');
  openSheet(`<h2 class="sheet-title">Ayarlar</h2>
  <div class="set-group">${row('shield','#0a84ff','Gizlilik','openPrivacy()')}${row('image','#168a86','QR kodum ve bağlantım','qrSheet()')}</div>
  <div class="set-group">${row('lock','#5856d6','Gizli hesap','togglePrivate()',`<span class="switch ${me?.is_private?'on':''}" id="privSw"></span>`)}${row('star','#34c759','Yakın arkadaşlar','openCloseFriends()')}${row('ban','#ff3b30','Engellenenler','openBlocked()')}</div>
  <div class="set-group">${row('bell','#ff9500','Bildirim ayarı','openPushSheet()')}${row('palette','#007aff','Görünüm','openTheme()')}${row('pin','#168050','Namaz vakitleri','placeSheet()')}</div>
  <div class="set-group">${row('star','#f2b134','Yıldızlı mesajlar','openStarred()')}${row('archive','#8e8e93','Gönderi arşivi','openArchive()')}${row('megaphone','#af52de','Yenilikler','closeSheet();showWhatsNew(true)')}</div>
  <div class="set-group">${adm}${row('logout','#ff3b30','Çıkış yap','signOut()')}</div>`);
};
window.togglePrivate=async()=>{
  const sw=$('privSw'),to=!sw.classList.contains('on');
  const {error}=await sb.from('profiles').update({is_private:to}).eq('id',user.id);
  if(error){toastErr(error.message);return}
  sw.classList.toggle('on',to);toast(to?'Hesabın gizli: yeni takipçiler onay ister':'Hesabın herkese açık');
};

/* ---------- sahip: onaylar ve e-posta ---------- */
async function admTeam(){
  const {data,error}=await sb.rpc('yg_admin_team');if(error)throw error;
  if(!$('admBody'))return;
  $('admBody').innerHTML=`<div class="adm-card"><div class="top"><b>Onay bekleyenler</b></div>${(data.requests||[]).map(r=>`<div class="adm-user"><div class="who"><b>@${esc(r.username||'?')}</b><small>${esc(r.email)}</small></div><button class="btn sm primary" data-id="${r.id}" data-e="${esc(r.email)}" onclick="admDecide(this.dataset.id,true,this.dataset.e)">Onayla</button><button class="btn sm" data-id="${r.id}" onclick="admDecide(this.dataset.id,false)">Reddet</button></div>`).join('')||'<p class="small">Bekleyen istek yok.</p>'}</div>
  <div class="adm-card"><div class="top"><b>Yöneticiler</b></div>${(data.admins||[]).map(a=>`<div class="adm-user"><div class="who"><b>@${esc(a.username||'?')} ${a.owner?'<span class="tag">Sahip</span>':''}</b><small>${esc(a.email)}</small></div>${a.owner?'':`<button class="btn sm danger" data-id="${a.id}" onclick="admRemove(this.dataset.id)">Kaldır</button>`}</div>`).join('')}</div>
  <div class="adm-card"><div class="top"><b>E-posta ile haber ver</b><span class="tag">${data.mail.set?'Kurulu':'Kurulu değil'}</span></div><p class="small">resend.com’da bu sahip e-postanla ücretsiz hesap aç, “API Keys” bölümünden anahtar oluştur ve buraya yapıştır. İstek gelince sana e-posta gider; onayı yine bu ekrandan verirsin.${data.mail.last?'<br>Son gönderim: '+esc(data.mail.last):''}</p><input class="input" id="mailKey" type="password" placeholder="re_…" autocomplete="off"><div class="acts"><button class="btn primary" onclick="admMailSave()">Kaydet</button></div></div>`;
}
window.admDecide=async(id,ok,email)=>{
  if(ok&&!confirm(email+' yönetici paneline girebilsin mi?'))return;
  const {error}=await sb.rpc('yg_admin_decide',{p_user:id,p_ok:ok});
  if(error){toastErr(error.message);return}
  toast(ok?'Onaylandı':'Reddedildi');admRender();
};
window.admRemove=async id=>{if(!confirm('Yönetici yetkisi kaldırılsın mı?'))return;const {error}=await sb.rpc('yg_admin_remove',{p_user:id});if(error){toastErr(error.message);return}toast('Yetki kaldırıldı');admRender()};
window.admMailSave=async()=>{
  const {error}=await sb.rpc('yg_admin_mail_set',{p_key:$('mailKey').value.trim(),p_site:location.origin});
  if(error){toastErr(error.message);return}
  toast('E-posta ayarı kaydedildi');admRender();
};

/* ---------- güncelleme afişi ---------- */
const NEWS=[["mic", "Canlı odalar", "Sesli ya da görüntülü oda aç, 8 kişiye kadar"], ["town", "Mahalle panosu", "İlçene göre duyuru, imece ve ilan"], ["megaphone", "Yayın kanalları", "Kanal aç, takipçilerine yaz"], ["music", "Müzik", "Gönderine ve hikâyene müzik ekle"], ["brush", "Stüdyo", "Yazı hikâyesi, kolaj ve tebrik kartı"], ["game", "Oyun ve etkinlik", "Sohbette XOX, Dört Taş, buluşma planı"], ["fire", "Seri ve rozetler", "Her gün gir, rozet topla"], ["bell", "Yeni bildirimler", "Tür tür aç/kapat, sessiz saat, bildirimden cevap"], ["lock", "Google ile giriş", "Tek dokunuşla hesabına gir"], ["palette", "Yepyeni tasarım", "Çini, Neon ve Sade görünüm"]];
window.showWhatsNew=(force=false)=>{
  let seen='';try{seen=localStorage.getItem('yg-whatsnew')||''}catch{}
  if(!force&&seen==='12')return;
  const el=$('whatsNew');
  el.innerHTML=`<div class="wn-card"><div class="wn-hero"><small>YERLİGRAM 12</small><h2>Çok iyi güncelleme geldi!</h2></div><div class="wn-list">${NEWS.map(([i,t,d])=>`<div><span>${ic(i)}</span><p><b>${t}</b><small>${d}</small></p></div>`).join('')}</div><button class="btn primary block" onclick="closeWhatsNew()">Devam</button></div>`;
  el.classList.remove('hidden');
};
window.closeWhatsNew=()=>{$('whatsNew').classList.add('hidden');try{localStorage.setItem('yg-whatsnew','12')}catch{}};

/* ============================================================
   v8: profil fotoğrafı, gizlilik, son görülme, sohbet kilidi/sabit/toplu,
   tek seferlik, notlar, hikâye çıkartmaları, yorum kontrolü, QR
   ============================================================ */
const photoMap=new Map(),myHidden={photo:new Set(),story:new Set()},restrictedSet=new Set(),lockedRooms=new Set(),unlockedRooms=new Set(),pinSet=new Set(),readMap=new Map(),onceSeen=new Set();
let mySet={hide_last_seen:false,hide_read:false,who_message:'all',who_tag:'all'};

async function loadV8(){
  const quiet=async f=>{try{await f()}catch(e){console.warn(e)}};
  await Promise.all([
    quiet(async()=>{const {data}=await sb.from('user_settings').select('*').eq('user_id',user.id).maybeSingle();if(data)mySet={...mySet,...data}}),
    quiet(async()=>{const {data}=await sb.from('privacy_hide').select('target_id,what').eq('owner_id',user.id);for(const r of data||[])myHidden[r.what]?.add(r.target_id)}),
    quiet(async()=>{const {data}=await sb.from('user_restrictions').select('target_user_id').eq('restrictor_id',user.id);(data||[]).forEach(r=>restrictedSet.add(r.target_user_id))}),
    quiet(async()=>{const {data}=await sb.from('chat_locks').select('room_id').eq('user_id',user.id);(data||[]).forEach(r=>lockedRooms.add(r.room_id))}),
    quiet(async()=>{const {data}=await sb.from('chat_pins').select('room_id').eq('user_id',user.id);(data||[]).forEach(r=>pinSet.add(r.room_id))}),
    quiet(loadReads),quiet(loadPhotos)
  ]);
  beat();
}
async function loadReads(){const {data}=await sb.from('chat_reads').select('room_id,read_at').eq('user_id',user.id);(data||[]).forEach(r=>readMap.set(r.room_id,r.read_at))}
const lastSeenMark=(roomId,member)=>{const a=readMap.get(roomId);return !member||(a&&new Date(a)>new Date(member))?a||member:member};
function beat(){if(user&&document.visibilityState==='visible')sb.from('presence').upsert({user_id:user.id,last_seen:new Date().toISOString()}).then(()=>{},()=>{})}
setInterval(()=>{if(bootDone)beat()},60000);

async function upsertSettings(patch){
  const next={...mySet,...patch};
  const {error}=await sb.from('user_settings').upsert({user_id:user.id,hide_last_seen:next.hide_last_seen,hide_read:next.hide_read,who_message:next.who_message,who_tag:next.who_tag});
  if(error){toastErr(error.message);return false}
  mySet=next;return true;
}

/* ---------- profil fotoğrafı ---------- */
async function loadPhotos(){
  const {data}=await sb.from('profile_photos').select('user_id,object_path').limit(500);
  if(!data?.length){photoMap.clear();return}
  const {data:ps}=await sb.from('profiles').select('id,username').in('id',data.map(r=>r.user_id));
  const names=Object.fromEntries((ps||[]).map(p=>[p.id,p.username]));
  const next=new Map();
  await Promise.all(data.map(async r=>{const n=names[r.user_id];if(!n)return;try{const u=await signed(r.object_path);if(u)next.set(n,u)}catch{}}));
  photoMap.clear();next.forEach((v,k)=>photoMap.set(k,v));
}
window.pickAvatar=()=>$('avatarFile').click();
window.avatarChosen=async input=>{
  const f=input.files?.[0];input.value='';if(!f)return;
  try{
    toast('Yükleniyor…');
    const url=URL.createObjectURL(f),img=await loadImg(url);URL.revokeObjectURL(url);
    const s=Math.min(img.width,img.height),c=document.createElement('canvas');c.width=c.height=480;
    c.getContext('2d').drawImage(img,(img.width-s)/2,(img.height-s)/2,s,s,0,0,480,480);
    const blob=await new Promise(r=>c.toBlob(r,'image/jpeg',.9));
    const {data:old}=await sb.from('profile_photos').select('object_path').eq('user_id',user.id).maybeSingle();
    const path=`${user.id}/avatar/${crypto.randomUUID()}.jpg`;
    const {error:ue}=await sb.storage.from(BUCKET).upload(path,blob,{contentType:'image/jpeg',cacheControl:'31536000'});if(ue)throw ue;
    const {error}=await sb.from('profile_photos').upsert({user_id:user.id,object_path:path,updated_at:new Date().toISOString()});if(error)throw error;
    if(old?.object_path)sb.storage.from(BUCKET).remove([old.object_path]).then(()=>{},()=>{});
    await loadPhotos();renderProfileHead();closeSheet();toast('Profil fotoğrafı güncellendi');loadFeed();loadStories();
  }catch(e){toastErr('Fotoğraf yüklenemedi: '+e.message)}
};
window.removeAvatar=async()=>{
  const {data:old}=await sb.from('profile_photos').select('object_path').eq('user_id',user.id).maybeSingle();
  const {error}=await sb.from('profile_photos').delete().eq('user_id',user.id);
  if(error){toastErr(error.message);return}
  if(old?.object_path)sb.storage.from(BUCKET).remove([old.object_path]).then(()=>{},()=>{});
  photoMap.delete(profile?.username);renderProfileHead();closeSheet();toast('Fotoğraf kaldırıldı');
};

/* ---------- kişi listesi: gizleme ---------- */
async function myPeople(){
  const [{data:a},{data:b}]=await Promise.all([sb.from('follows').select('follower_id').eq('following_id',user.id),sb.from('follows').select('following_id').eq('follower_id',user.id)]);
  const ids=[...new Set([...(a||[]).map(r=>r.follower_id),...(b||[]).map(r=>r.following_id),...myHidden.photo,...myHidden.story])].filter(x=>x&&x!==user.id);
  if(!ids.length)return [];
  const {data:ps}=await sb.from('profiles').select('id,username,display_name').in('id',ids);
  return ps||[];
}
window.hideSheet=async what=>{
  const title=what==='photo'?'Profil fotoğrafını gizle':'Hikâyemi gizle';
  openSheet(`<h2 class="sheet-title">${title}</h2><p class="sheet-sub">Seçtiğin kişiler ${what==='photo'?'profil fotoğrafını':'hikâyelerini'} göremez. Onlara haber verilmez.</p><input class="input" id="hideQ" placeholder="Kullanıcı ara…" autocomplete="off"><div class="find-list" id="hideList"><div class="muted">Yükleniyor…</div></div><div class="sheet-actions"><button class="btn primary" onclick="openPrivacy()">Tamam</button></div>`);
  const row=p=>`<div class="userrow">${avatar(p.username,40)}<b style="flex:1;min-width:0">@${esc(p.username)}</b><button class="btn sm ${myHidden[what].has(p.id)?'primary':''}" data-id="${p.id}" onclick="toggleHide('${what}',this)">${myHidden[what].has(p.id)?'Gizli':'Gizle'}</button></div>`;
  const paint=list=>{const box=$('hideList');if(box)box.innerHTML=list.map(row).join('')||'<div class="muted">Kimse bulunamadı. Yukarıdan ara.</div>'};
  const base=await myPeople();paint(base);
  $('hideQ')?.addEventListener('input',debounce(async()=>{const q=$('hideQ').value.trim();if(q.length<2){paint(base);return}const {data}=await sb.rpc('search_profiles',{p_query:q,p_limit:20});paint((data||[]).filter(p=>p.id!==user.id))},250));
};
window.toggleHide=async(what,btn)=>{
  const id=btn.dataset.id,on=myHidden[what].has(id);btn.disabled=true;
  const {error}=on?await sb.from('privacy_hide').delete().eq('owner_id',user.id).eq('target_id',id).eq('what',what):await sb.from('privacy_hide').insert({owner_id:user.id,target_id:id,what});
  btn.disabled=false;if(error){toastErr(error.message);return}
  if(on)myHidden[what].delete(id);else myHidden[what].add(id);
  btn.textContent=on?'Gizle':'Gizli';btn.classList.toggle('primary',!on);
};

/* ---------- gizlilik ekranı ---------- */
const WHO={all:'Herkes',following:'Takip ettiklerim',none:'Hiç kimse'};
window.openPrivacy=()=>{
  const sw=(label,sub,key)=>`<button class="set-row" onclick="toggleSet('${key}')"><b>${label}<small>${sub}</small></b><span class="switch ${mySet[key]?'on':''}" id="sw_${key}"></span></button>`;
  const sel=(label,key)=>`<label class="set-row"><b>${label}</b><select class="set-sel" onchange="setWho('${key}',this.value)">${Object.entries(WHO).map(([v,t])=>`<option value="${v}" ${mySet[key]===v?'selected':''}>${t}</option>`).join('')}</select></label>`;
  const nav=(label,fn,n)=>`<button class="set-row" onclick="${fn}"><b>${label}</b>${n?`<small>${n} kişi</small>`:''}<span class="chev">›</span></button>`;
  openSheet(`<h2 class="sheet-title">Gizlilik</h2>
    <div class="set-group">${nav('Profil fotoğrafımı gizle',"hideSheet('photo')",myHidden.photo.size)}${nav('Hikâyemi gizle',"hideSheet('story')",myHidden.story.size)}${nav('Kısıtlananlar','restrictedSheet()',restrictedSet.size)}</div>
    <div class="set-group">${sw('Son görülme ve çevrimiçi gizli','Sen de başkalarınınkini göremezsin','hide_last_seen')}${sw('Mavi tik kapalı','Okuduğun görünmez; sen de göremezsin','hide_read')}</div>
    <div class="set-group">${sel('Kim mesaj atabilir','who_message')}${sel('Kim beni etiketleyebilir','who_tag')}</div>
    <div class="set-group"><button class="set-row" onclick="signOutOthers()"><b>Diğer cihazlardan çıkış yap<small>Bu cihaz açık kalır</small></b><span class="chev">›</span></button></div>`);
};
window.toggleSet=async key=>{if(await upsertSettings({[key]:!mySet[key]}))$('sw_'+key)?.classList.toggle('on',mySet[key])};
window.setWho=async(key,v)=>{if(await upsertSettings({[key]:v}))toast('Kaydedildi')};
window.signOutOthers=async()=>{
  const ok=await askConfirm({title:'Diğer cihazlardan çıkılsın mı?',text:'Telefon, tablet ve bilgisayardaki diğer oturumların kapatılır. Açık olanlarda kapanması bir saati bulabilir.',ok:'Çıkış yap',danger:true});
  if(!ok)return;
  const {error}=await sb.auth.signOut({scope:'others'});
  if(error)toastErr(error.message);else toast('Diğer oturumlar kapatıldı');
};
window.restrictedSheet=async()=>{
  const ids=[...restrictedSet];
  const {data:ps}=ids.length?await sb.from('profiles').select('id,username').in('id',ids):{data:[]};
  openSheet(`<h2 class="sheet-title">Kısıtlananlar</h2><p class="sheet-sub">Yorumlarını yalnızca kendileri ve sen görürsün, bildirimleri gelmez, mesajlarını okuduğunu göremezler. Birini kısıtlamak için profilindeki ••• menüsüne gir.</p>${(ps||[]).map(p=>`<div class="userrow">${avatar(p.username,40)}<b style="flex:1">@${esc(p.username)}</b><button class="btn sm" data-id="${p.id}" onclick="unrestrict(this.dataset.id)">Kaldır</button></div>`).join('')||'<div class="empty"><b>Kimseyi kısıtlamadın</b></div>'}<div class="sheet-actions"><button class="btn primary" onclick="openPrivacy()">Tamam</button></div>`);
};
window.unrestrict=async id=>{const {error}=await sb.from('user_restrictions').delete().eq('restrictor_id',user.id).eq('target_user_id',id);if(error){toastErr(error.message);return}restrictedSet.delete(id);restrictedSheet()};

/* ---------- QR ve profil bağlantısı ---------- */
const profileLink=()=>location.origin+location.pathname+'?u='+encodeURIComponent(profile?.username||'');
window.qrSheet=async()=>{
  openSheet(`<h2 class="sheet-title">@${esc(profile?.username||'')}</h2><p class="sheet-sub">Kodu okutan seni YERLİGRAM’da bulur.</p><div class="qr-box" id="qrBox">Hazırlanıyor…</div><p class="small qr-link">${esc(profileLink())}</p><div class="sheet-actions"><button class="btn" onclick="copyLink()">Kopyala</button><button class="btn primary" onclick="shareProfile()">Paylaş</button></div>`);
  try{const m=await import('https://esm.sh/qrcode-generator@1.4.4');const q=(m.default||m)(0,'M');q.addData(profileLink());q.make();if($('qrBox'))$('qrBox').innerHTML=q.createSvgTag({cellSize:6,margin:12,scalable:true})}
  catch{if($('qrBox'))$('qrBox').textContent='QR kod için internet gerekiyor.'}
};
window.copyLink=async()=>{try{await navigator.clipboard.writeText(profileLink());toast('Bağlantı kopyalandı')}catch{toastErr('Kopyalanamadı')}};
window.shareProfile=async()=>{try{if(navigator.share)await navigator.share({title:'YERLİGRAM',url:profileLink()});else await copyLink()}catch{}};
async function openByUsername(name){const {data}=await sb.from('profiles').select('id').eq('username',name).maybeSingle();if(data)openUser(data.id);else toastErr('Kullanıcı bulunamadı.')}

/* ---------- şifre doğrulama ve sohbet kilidi ---------- */
let pwResolve=null;
function askPassword(title){
  return new Promise(res=>{
    pwResolve?.(false);pwResolve=res;
    openSheet(`<h2 class="sheet-title">${esc(title)}</h2><p class="sheet-sub">Hesap şifreni gir.</p><input class="input" type="password" id="pwIn" autocomplete="current-password" placeholder="Şifre" onkeydown="if(event.key==='Enter')pwOk()"><div class="sheet-actions"><button class="btn" onclick="pwCancel()">Vazgeç</button><button class="btn primary" onclick="pwOk()">Aç</button></div>`);
  });
}
window.pwCancel=()=>{const r=pwResolve;pwResolve=null;closeSheet();r?.(false)};
window.pwOk=async()=>{
  const pw=$('pwIn')?.value;if(!pw)return;
  const {data}=await sb.auth.getUser();
  const {error}=await sb.auth.signInWithPassword({email:data?.user?.email,password:pw});
  if(error){toastErr('Şifre yanlış.');return}
  const r=pwResolve;pwResolve=null;closeSheet();r?.(true);
};
async function passLock(roomId){
  if(!lockedRooms.has(roomId)||unlockedRooms.has(roomId))return true;
  if(!await askPassword('Kilitli sohbet'))return false;
  unlockedRooms.add(roomId);return true;
}
window.toggleLock=async()=>{
  const room=activeRoom,on=lockedRooms.has(room);closeSheet();
  if(on&&!await askPassword('Kilidi kaldır'))return;
  const {error}=on?await sb.from('chat_locks').delete().eq('user_id',user.id).eq('room_id',room):await sb.from('chat_locks').insert({user_id:user.id,room_id:room});
  if(error){toastErr(error.message);return}
  if(on)lockedRooms.delete(room);else{lockedRooms.add(room);unlockedRooms.add(room)}
  toast(on?'Kilit kaldırıldı':'Sohbet kilitlendi');
};
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden'){if(activeRoom&&lockedRooms.has(activeRoom))backToRooms();unlockedRooms.clear()}else if(bootDone)beat()});

/* ---------- toplu mesaj ---------- */
window.broadcastSheet=async()=>{
  openSheet(`<h2 class="sheet-title">Toplu mesaj</h2><p class="sheet-sub">Seçtiklerine ayrı ayrı, şifreli gider. Birbirlerini görmezler.</p><div class="find-list" id="bcList"><div class="muted">Yükleniyor…</div></div><textarea class="input" id="bcText" rows="3" maxlength="1000" placeholder="Mesajın"></textarea><div class="sheet-actions"><button class="btn" onclick="closeSheet()">Vazgeç</button><button class="btn primary" id="bcGo" onclick="sendBroadcast()">Gönder</button></div>`);
  const {data}=await sb.from('chat_members').select('room_id,chat_rooms(room_type)').eq('user_id',user.id);
  const ids=(data||[]).filter(r=>r.chat_rooms?.room_type==='direct').map(r=>r.room_id);
  const {data:all}=ids.length?await sb.from('chat_members').select('room_id,user_id').in('room_id',ids):{data:[]};
  const others=(all||[]).filter(r=>r.user_id!==user.id&&ids.includes(r.room_id));
  const {data:ps}=others.length?await sb.from('profiles').select('id,username').in('id',others.map(r=>r.user_id)):{data:[]};
  const pm=Object.fromEntries((ps||[]).map(p=>[p.id,p.username]));
  if($('bcList'))$('bcList').innerHTML=others.map(r=>`<label class="userrow">${avatar(pm[r.user_id],38)}<b style="flex:1">@${esc(pm[r.user_id]||'kullanıcı')}</b><input type="checkbox" class="bc-check" data-r="${r.room_id}" data-p="${r.user_id}"></label>`).join('')||'<div class="muted">Önce birileriyle sohbet başlat.</div>';
};
window.sendBroadcast=async()=>{
  const text=$('bcText').value.trim(),sel=[...document.querySelectorAll('.bc-check:checked')];
  if(!text||!sel.length){toastErr('Kişi seç ve mesaj yaz.');return}
  $('bcGo').disabled=true;let ok=0;
  for(const c of sel){
    try{const cr=await roomCrypto('direct',c.dataset.p,c.dataset.r);const enc=await encryptText(buildBody({text}),cr.key);
      const {error}=await sb.from('chat_messages').insert({room_id:c.dataset.r,sender_id:user.id,...enc});if(!error)ok++}catch{}
  }
  closeSheet();toast(`${ok}/${sel.length} kişiye gönderildi`);loadRooms();
};

/* ---------- tek seferlik fotoğraf ---------- */
async function loadOnce(rows){
  const ids=rows.filter(m=>m.view_once).map(m=>m.id);if(!ids.length)return;
  const {data}=await sb.from('once_views').select('message_id').in('message_id',ids);(data||[]).forEach(r=>onceSeen.add(r.message_id));
}
function onceHtml(m,own){
  const seen=onceSeen.has(m.id);
  return `<button class="postcard once ${seen?'used':''}" ${own||seen?'':`onclick="event.stopPropagation();openOnce('${m.id}')"`}><span class="one">1</span><span>${seen?'Açıldı':own?'Tek seferlik fotoğraf':'Fotoğrafı gör (bir kez)'}</span></button>`;
}
window.openOnce=async id=>{
  const st=msgStore.get(id);if(!st?.mediaPath||onceSeen.has(id))return;
  try{
    const url=await decryptMedia(st,roomAesKey);
    const {error}=await sb.from('once_views').insert({message_id:id,user_id:user.id});
    if(error){URL.revokeObjectURL(url);onceSeen.add(id);renderMessages(lastRows,false);toastErr('Bu fotoğraf daha önce açılmış.');return}
    onceSeen.add(id);renderMessages(lastRows,false);
    $('storyBox').innerHTML=`<div class="vtop"><b>Tek seferlik</b><button class="x" onclick="closeStory()" aria-label="Kapat">${ic('close','sm')}</button></div><img src="${url}" alt="" oncontextmenu="return false" data-once="1">`;
    $('storyViewer').classList.add('show');
  }catch(e){toastErr('Açılamadı: '+e.message)}
};

/* ---------- notlar ---------- */
let noteList=[];
async function loadNotes(){
  const box=$('notesRow');if(!box)return;
  let rows=[];try{const {data}=await sb.from('notes').select('user_id,body,audience,created_at');rows=(data||[]).filter(n=>Date.now()-new Date(n.created_at)<864e5)}catch{}
  const ids=rows.map(r=>r.user_id);
  const {data:ps}=ids.length?await sb.from('profiles').select('id,username').in('id',ids):{data:[]};
  const pm=Object.fromEntries((ps||[]).map(p=>[p.id,p.username]));
  noteList=rows.map(r=>({...r,username:pm[r.user_id]||'kullanıcı'}));
  const mine=noteList.find(n=>n.user_id===user.id);
  const item=(n,own)=>`<button class="note" data-id="${n?.user_id||user.id}" onclick="${own?'noteSheet()':'openNote(this.dataset.id)'}"><span class="bubble ${n?.body?'':'empty-n'}">${esc(n?.body||'Not yaz…')}</span>${avatar(own?profile?.username:n.username,56)}<small>${own?'Notun':esc(n.username)}</small></button>`;
  box.innerHTML=item(mine,true)+noteList.filter(n=>n.user_id!==user.id).map(n=>item(n,false)).join('');
}
window.noteSheet=()=>{
  const mine=noteList.find(n=>n.user_id===user.id);
  openSheet(`<h2 class="sheet-title">Notun</h2><p class="sheet-sub">24 saat sohbet listesinin üstünde durur.</p><input class="input" id="noteIn" maxlength="60" placeholder="Aklından ne geçiyor?" value="${esc(mine?.body||'')}" autocomplete="off"><select class="input" id="noteAud"><option value="followers">Takipçilerim</option><option value="close" ${mine?.audience==='close'?'selected':''}>Yakın arkadaşlarım</option></select><div class="sheet-actions">${mine?'<button class="btn danger" onclick="saveNote(true)">Sil</button>':'<button class="btn" onclick="closeSheet()">Vazgeç</button>'}<button class="btn primary" onclick="saveNote()">Paylaş</button></div>`);
};
window.saveNote=async del=>{
  let error;
  if(del)({error}=await sb.from('notes').delete().eq('user_id',user.id));
  else{const body=$('noteIn').value.trim();if(!body)return;({error}=await sb.from('notes').upsert({user_id:user.id,body,audience:$('noteAud').value,created_at:new Date().toISOString()}))}
  if(error){toastErr(error.message);return}
  closeSheet();loadNotes();
};
window.openNote=id=>{
  const n=noteList.find(x=>x.user_id===id);if(!n)return;
  openSheet(`<h2 class="sheet-title">@${esc(n.username)}</h2><p class="note-big">${esc(n.body)}</p><p class="sheet-sub">${timeAgo(n.created_at)}</p><div class="sheet-actions"><button class="btn primary" data-id="${n.user_id}" data-u="${esc(n.username)}" onclick="closeSheet();openDirect(this.dataset.id,this.dataset.u)">Mesaj yaz</button></div>`);
};

/* ---------- hikâye çıkartmaları ---------- */
const storyStk=new Map(),mySlides=new Map();
async function loadStickers(ids){
  if(!ids.length)return;
  try{
    const [{data},{data:v}]=await Promise.all([sb.from('story_stickers').select('story_id,kind,data').in('story_id',ids),sb.from('story_slider_votes').select('story_id,val').eq('user_id',user.id).in('story_id',ids)]);
    ids.forEach(i=>storyStk.delete(i));
    for(const s of data||[]){if(!storyStk.has(s.story_id))storyStk.set(s.story_id,[]);storyStk.get(s.story_id).push(s)}
    (v||[]).forEach(r=>mySlides.set(r.story_id,r.val));
  }catch{}
}
const untilTxt=at=>{const s=(new Date(at)-Date.now())/1000;if(s<=0)return 'Süre doldu!';const d=Math.floor(s/86400),h=Math.floor(s%86400/3600),m=Math.floor(s%3600/60);return d?`${d} gün ${h} saat`:h?`${h} saat ${m} dk`:`${m} dk`};
function stickersHtml(s,own){
  const list=storyStk.get(s.id);if(!list?.length||s.hl)return '';
  return `<div class="stks">${list.map(k=>{const d=k.data||{};
    if(k.kind==='countdown')return `<div class="stk cd"><small>${esc(d.title||'Geri sayım')}</small><b>${untilTxt(d.at)}</b></div>`;
    if(k.kind==='mention')return `<button class="stk men" data-id="${esc(d.user_id||'')}" onclick="closeStory();openUser(this.dataset.id)">@${esc(d.username||'')}</button>`;
    const v=mySlides.get(s.id);
    return `<div class="stk sl"><small>${esc(d.q||'')}</small><div class="slrow"><span>${esc(d.emoji||'😍')}</span><input type="range" min="0" max="100" value="${v??50}" ${own||v!==undefined?'disabled':''} ontouchstart="pauseStory()" onpointerdown="pauseStory()" onchange="voteSlider('${s.id}',this.value)"></div><small class="slres" id="slres">${v!==undefined?'Oyun kaydedildi':''}</small></div>`}).join('')}</div>`;
}
async function paintSlider(id){
  if(!storyStk.get(id)?.some(k=>k.kind==='slider')||!$('slres'))return;
  const {data}=await sb.rpc('yg_slider',{p_story:id});
  if(data&&$('slres')&&sv.list[sv.i]?.id===id)$('slres').textContent=data.n?`${data.n} oy · ortalama %${data.avg}`:'Henüz oy yok';
}
window.pauseStory=pauseStory;
window.voteSlider=async(id,val)=>{
  const {error}=await sb.from('story_slider_votes').insert({story_id:id,user_id:user.id,val:+val});
  if(error){toastErr(error.message);return}
  mySlides.set(id,+val);toast('Oyun gönderildi');showStory();
};
function setStk(on){$('stkBox').classList.toggle('hidden',!on);$('stkToggle').classList.toggle('on',on);if(!on)['stkCdTitle','stkCdAt','stkMen','stkQ'].forEach(i=>$(i).value='')}
window.toggleStk=()=>setStk($('stkBox').classList.contains('hidden'));
async function readStk(){
  if($('stkBox').classList.contains('hidden'))return [];
  const out=[],at=$('stkCdAt').value,men=$('stkMen').value.trim().replace(/^@/,''),q=$('stkQ').value.trim();
  if(at){const t=new Date(at);if(!(t>new Date()))throw new Error('Geri sayım için ileri bir zaman seç.');out.push({kind:'countdown',data:{title:$('stkCdTitle').value.trim()||'Geri sayım',at:t.toISOString()}})}
  if(men){const {data}=await sb.from('profiles').select('id,username').eq('username',men).maybeSingle();if(!data)throw new Error('Etiketlenecek kullanıcı bulunamadı: '+men);out.push({kind:'mention',data:{user_id:data.id,username:data.username}})}
  if(q)out.push({kind:'slider',data:{q,emoji:$('stkEmoji').value}});
  return out;
}

/* ---------- beğeni / yorum kontrolü ---------- */
window.togglePostFlag=async(id,key)=>{
  const p=postStore.get(id);if(!p||p.user_id!==user.id)return;
  const val=!p[key];
  const {error}=await sb.from('posts').update({[key]:val}).eq('id',id).eq('user_id',user.id);
  if(error){toastErr(error.message);return}
  p[key]=val;paintReaction(id);closeSheet();
  toast(key==='hide_likes'?(val?'Beğeni sayısı gizlendi':'Beğeni sayısı görünür'):(val?'Yorumlar kapatıldı':'Yorumlar açıldı'));
};
window.pinComment=async(cid,pid,on)=>{const {error}=await sb.rpc('yg_pin_comment',{p_id:cid,p_on:on==='1'});if(error){toastErr(error.message);return}loadComments(pid)};


/* ============================================================
   YERLİGRAM 12 — yeni özellikler
   ============================================================ */
const LS={get(k,d){try{const v=localStorage.getItem(k);return v==null?d:JSON.parse(v)}catch{return d}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch{}},del(k){try{localStorage.removeItem(k)}catch{}}};
const mine=k=>k+'-'+user.id;
const trDT=s=>new Date(s).toLocaleString('tr-TR',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
const localDT=d=>new Date(d-d.getTimezoneOffset()*6e4).toISOString().slice(0,16);
const head=(t,s='')=>`<h2 class="sheet-title">${t}</h2>${s?`<p class="sheet-sub">${s}</p>`:''}`;
const mitem=(icon,title,sub,fn)=>`<button class="menu-item" onclick="${fn}"><span class="ico">${ic(icon)}</span><div><b>${title}</b>${sub?`<small>${sub}</small>`:''}</div></button>`;
const empty=(icon,t,s='')=>`<div class="empty">${ic(icon)}<b>${t}</b>${s}</div>`;
async function q(p){const {data,error}=await p;if(error)throw error;return data}
function trErr(m){const t=[[/invalid login credentials/i,'E-posta veya şifre yanlış.'],[/already (been )?registered/i,'Bu e-posta ile zaten hesap var. Giriş yap.'],[/email not confirmed/i,'E-postan henüz doğrulanmamış.'],[/rate limit|too many|security purposes/i,'Çok fazla deneme oldu, birkaç dakika bekle.'],[/password should|weak password/i,'Şifre çok zayıf; en az 8 karakter kullan.'],[/different from the old/i,'Yeni şifre eskisiyle aynı olamaz.'],[/failed to fetch|network/i,'İnternet bağlantını kontrol et.'],[/row-level security/i,'Bunu yapmaya yetkin yok.'],[/duplicate key/i,'Bu zaten var.'],[/jwt expired/i,'Oturum süresi doldu; yeniden giriş yap.']];for(const [r,s] of t)if(r.test(m))return s;return m}
const safe=fn=>async(...a)=>{try{await fn(...a)}catch(e){toastErr(trErr(e.message||String(e)))}};
async function unames(ids){const u=[...new Set(ids.filter(Boolean))];if(!u.length)return{};const {data}=await sb.from('profiles').select('id,username').in('id',u);return Object.fromEntries((data||[]).map(p=>[p.id,p.username]))}
const inChat=()=>activeRoom&&!$('chatPanel').classList.contains('hidden');
function saveBlob(blob,name){const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),5000)}
const newCanvas=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c};
const toBlob=(c,type='image/jpeg',k=.9)=>new Promise(r=>c.toBlob(r,type,k));

/* ---------- veri tasarrufu: imzalı bağlantı önbelleği, küçültme, DM önbelleği ---------- */
let signMem=null;
function signMap(){if(!signMem){signMem=LS.get(mine('yg-urls'),{});const n=Date.now();for(const k in signMem)if(!(signMem[k]?.[1]>n))delete signMem[k]}return signMem}
const signSave=debounce(()=>{const e=Object.entries(signMap());if(e.length>600)signMem=Object.fromEntries(e.slice(-500));LS.set(mine('yg-urls'),signMem)},800);
signed=async path=>{
  if(!path)return null;
  const m=signMap(),hit=m[path];if(hit&&hit[1]>Date.now())return hit[0];
  const {data}=await sb.storage.from(BUCKET).createSignedUrl(path,604800);
  const u=data?.signedUrl||null;if(u){m[path]=[u,Date.now()+6*864e5];signSave()}return u;
};
async function shrink(file){
  if(!/^image\/(jpe?g|png|webp)$/.test(file.type)||file.size<350*1024)return file;
  try{
    const bmp=await createImageBitmap(file),k=Math.min(1,1600/Math.max(bmp.width,bmp.height));
    const c=newCanvas(Math.round(bmp.width*k),Math.round(bmp.height*k)),x=c.getContext('2d');
    x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.drawImage(bmp,0,0,c.width,c.height);
    const b=await toBlob(c,'image/jpeg',.84);
    return b&&b.size<file.size?new File([b],file.name.replace(/\.\w+$/,'')+'.jpg',{type:'image/jpeg'}):file;
  }catch{return file}
}
const _upload=uploadMedia;
uploadMedia=async(file,vis,postId=null)=>_upload(await shrink(file),vis,postId);
decryptMedia=async(st,key)=>{
  let buf=null,cache=null;const id='/yg-dm/'+st.mediaPath;
  try{cache=await caches.open('yg-dm-v1');const hit=await cache.match(id);if(hit)buf=new Uint8Array(await hit.arrayBuffer())}catch{}
  if(!buf){
    const {data,error}=await sb.storage.from(BUCKET).download(st.mediaPath);
    if(error||!data)throw new Error(error?.message||'indirilemedi');
    buf=new Uint8Array(await data.arrayBuffer());
    if(cache&&!st.once){try{const k=await cache.keys();if(k.length>150)for(const r of k.slice(0,30))await cache.delete(r);await cache.put(id,new Response(buf))}catch{}}
  }
  const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:buf.slice(0,12)},key,buf.slice(12));
  return URL.createObjectURL(new Blob([plain],{type:st.media?.mt||'application/octet-stream'}));
};

/* ---------- giriş: Google, şifre sıfırlama, PIN ---------- */
window.googleLogin=async()=>{
  msg('authStatus','Google açılıyor…');
  const {error}=await sb.auth.signInWithOAuth({provider:'google',options:{redirectTo:location.origin,queryParams:{prompt:'select_account'}}});
  if(error)msg('authStatus',trErr(error.message));
};
window.forgotPass=async()=>{
  const email=$('email').value.trim();
  if(!email){msg('authStatus','Önce e-postanı yaz, sonra “Şifremi unuttum”a dokun.');return}
  msg('authStatus','Gönderiliyor…');
  const {error}=await sb.auth.resetPasswordForEmail(email,{redirectTo:location.origin});
  msg('authStatus',error?'Sıfırlama e-postası şu an gönderilemedi. Gmail ile kaydolduysan “Google ile giriş yap” aynı hesabı açar.':'Sıfırlama bağlantısı gönderildi. Gelmezse spam klasörüne bak.');
};
const hasPw=()=>{const a=user?.app_metadata;return (a?.providers||[a?.provider]).includes('email')};
window.passSheet=()=>openSheet(head(hasPw()?'Şifreyi değiştir':'Şifre belirle','En az 8 karakter.')+`<input class="input" type="password" id="np1" placeholder="Yeni şifre" autocomplete="new-password"><input class="input" type="password" id="np2" placeholder="Yeni şifre (tekrar)" autocomplete="new-password"><button class="btn primary block" onclick="passSave()">Kaydet</button>`);
window.passSave=safe(async()=>{const a=$('np1').value,b=$('np2').value;if(a.length<8)return toastErr('En az 8 karakter.');if(a!==b)return toastErr('Şifreler aynı değil.');await q(sb.auth.updateUser({password:a}));closeSheet();toast('Şifren güncellendi')});
sb.auth.onAuthStateChange(e=>{if(e==='PASSWORD_RECOVERY')setTimeout(()=>passSheet(),1800)});
const pinHash=async v=>b64(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(user.id+':'+v)));
const _askPw=askPassword;
askPassword=title=>hasPw()?_askPw(title):new Promise(res=>{
  const has=!!LS.get(mine('yg-pin'),'');pwResolve?.(false);pwResolve=res;
  openSheet(head(esc(title),has?'Sohbet PIN’ini gir.':'Google ile girdiğin için şifren yok. 4–8 rakamlı bir sohbet PIN’i belirle.')+`<input class="input pin" id="pinIn" type="password" inputmode="numeric" maxlength="8" placeholder="PIN" autocomplete="off" onkeydown="if(event.key==='Enter')pinOk()">${has?'':'<input class="input pin" id="pinIn2" type="password" inputmode="numeric" maxlength="8" placeholder="PIN (tekrar)" autocomplete="off">'}<div class="sheet-actions"><button class="btn" onclick="pwCancel()">Vazgeç</button><button class="btn primary" onclick="pinOk()">Tamam</button></div>`);
});
window.pinOk=async()=>{
  const v=$('pinIn')?.value||'';if(!/^\d{4,8}$/.test(v))return toastErr('PIN 4–8 rakam olmalı.');
  const stored=LS.get(mine('yg-pin'),'');
  if(stored){if(await pinHash(v)!==stored)return toastErr('PIN yanlış.')}
  else{if($('pinIn2').value!==v)return toastErr('PIN’ler aynı değil.');LS.set(mine('yg-pin'),await pinHash(v))}
  const r=pwResolve;pwResolve=null;closeSheet();r?.(true);
};
const _signOut=window.signOut;
window.signOut=async()=>{if(user){LS.del(mine('yg-pin'));LS.del(mine('yg-urls'))}try{await caches.delete('yg-dm-v1')}catch{}await _signOut()};
window.unlockAdmin=async()=>{
  const pw=$('admPass')?.value;if(!pw)return;$('admGo').disabled=true;
  const {data,error}=await sb.rpc('yg_admin_unlock',{p_pass:pw});
  if(error||data!==true){$('admGo').disabled=false;toastErr(error?trErr(error.message):'Şifre yanlış.');return}
  unlockedAt=Date.now();closeSheet();openAdmin(unlockTab);
};

/* ---------- ana sayfa: karşılama, hızlı erişim, onay kutusu, doğum günü ---------- */
let streak=null,feedMode='all';
const TILES=[['mic','Canlı oda','openRooms()','#e11d48','#fb923c'],['town','Mahalle','openBoard()','#0f766e','#2dd4bf'],['megaphone','Kanallar','openChannels()','#7c3aed','#ec4899'],['music','Müzik','openMusicLib()','#2563eb','#22d3ee'],['brush','Stüdyo','openStudio()','#c2410c','#facc15'],['game','Oyunlar','openGames()','#4f46e5','#a855f7'],['cal','Etkinlik','openEvents()','#047857','#84cc16'],['fire','Seri & rozet','openBadges()','#dc2626','#fbbf24']];
const MORE=[['chart','İstatistik','openStats()'],['star','Anılar','openMemories()'],['heart','Hareketler','openActivity()'],['gift','Tebrik kartı','openCards()'],['timer','Taslaklar','openDrafts()'],['eye','Kullanım süresi','openUsage()'],['trophy','Yıl özeti','openYear()'],['sticker','Çıkartmalar','openStickers()'],['bell','Bildirim seçimi','openNotifyPrefs()'],['pin','Namaz vakti','placeSheet()'],['image','QR kodum','qrSheet()'],['palette','Görünüm','openTheme()'],['ban','Gizli kelimeler','openHidden()'],['gift','Doğum günüm','openBirthday()'],['dl','Verilerim','downloadMyData()'],['wrench','Ayarlar','openSettings()']];
const PAL=[['#0369a1','#38bdf8'],['#b45309','#fbbf24'],['#be123c','#fb7185'],['#6d28d9','#c084fc'],['#15803d','#4ade80'],['#0e7490','#67e8f9'],['#9a3412','#fdba74'],['#1d4ed8','#93c5fd']];
function greeting(){const d=new Date(),h=d.getHours();if(d.getDay()===5&&h>=5&&h<19)return 'Hayırlı cumalar';return h<5?'İyi geceler':h<11?'Günaydın':h<18?'İyi günler':h<23?'İyi akşamlar':'İyi geceler'}
function dateLine(){const d=new Date();let hic='';try{hic=new Intl.DateTimeFormat('tr-TR-u-ca-islamic-umalqura',{day:'numeric',month:'long',year:'numeric'}).format(d).replace(/\s*(AH|Hicri)\s*/,'')}catch{}return d.toLocaleDateString('tr-TR',{weekday:'long',day:'numeric',month:'long'})+(hic?' · '+hic:'')}
function renderHome(){
  const el=$('ygHome');if(!el)return;
  const name=esc(String(profile?.display_name||profile?.username||'').split(' ')[0]);
  el.innerHTML=`<div class="hero"><div class="hero-txt"><small>${dateLine()}</small><h2>${greeting()}, <span>${name}</span></h2></div><button class="streak-pill" onclick="openBadges()" aria-label="Seri">${ic('fire','sm')}<b id="streakDays">${streak?.days||1}</b></button></div>
  <div class="qrow">${TILES.map(([i,t,f,a,b])=>`<button class="qt" onclick="${f}"><span style="--a:${a};--b:${b}">${ic(i)}</span><small>${t}</small></button>`).join('')}<button class="qt" onclick="go('hub')"><span style="--a:#334155;--b:#94a3b8">${ic('grid')}</span><small>Tümü</small></button></div>
  <div id="ygAdminInbox"></div><div id="ygBday"></div>
  <div class="chips fchips">${[['all','Herkes'],['follow','Takip ettiklerim'],['fav','Favoriler']].map(([k,l])=>`<button class="chip ${feedMode===k?'on':''}" data-k="${k}" onclick="setFeedMode('${k}')">${l}</button>`).join('')}</div>`;
  adminInbox();birthdayCard().catch(()=>{});
}
window.setFeedMode=k=>{feedMode=k;document.querySelectorAll('.fchips .chip').forEach(b=>b.classList.toggle('on',b.dataset.k===k));applyFeedFilter()};
async function adminInbox(){
  const el=$('ygAdminInbox');if(!el)return;
  if(!ME.owner){el.innerHTML='';return}
  const {data,error}=await sb.rpc('yg_admin_team');
  if(error||!data?.requests?.length){el.innerHTML='';return}
  el.innerHTML=`<div class="ygcard inbox"><b class="row">${ic('shield','sm')}Yönetici paneli isteği (${data.requests.length})</b>${data.requests.map(r=>`<div class="adm-user"><div class="who"><b>@${esc(r.username||'?')}</b><small>${esc(r.email)}</small></div><button class="btn sm primary" data-id="${r.id}" onclick="decideReq(this.dataset.id,true)">Onayla</button><button class="btn sm" data-id="${r.id}" onclick="decideReq(this.dataset.id,false)">Reddet</button></div>`).join('')}<small class="muted">Onayladığın kişi panele ancak sabit yönetici şifresiyle girebilir.</small></div>`;
}
window.decideReq=safe(async(id,ok)=>{
  if(ok&&!await askConfirm({title:'Onaylansın mı?',text:'Bu kişi yönetici paneline girebilecek (sabit şifreyi de bilmesi gerekir).',ok:'Onayla'}))return;
  await q(sb.rpc('yg_admin_decide',{p_user:id,p_ok:ok}));toast(ok?'Onaylandı':'Reddedildi');adminInbox();
});
async function birthdayCard(){
  const el=$('ygBday');if(!el)return;const d=new Date();
  const {data}=await sb.from('birthdays').select('user_id').eq('month',d.getMonth()+1).eq('day',d.getDate()).neq('user_id',user.id).limit(10);
  if(!data?.length){el.innerHTML='';return}
  const un=await unames(data.map(x=>x.user_id));
  el.innerHTML=data.map(x=>`<div class="ygcard bday"><span class="big">🎂</span><div><b>@${esc(un[x.user_id]||'?')}</b><small>Bugün doğum günü</small></div><button class="btn sm primary" data-id="${x.user_id}" data-n="${esc(un[x.user_id]||'')}" onclick="celebrate(this.dataset.id,this.dataset.n)">Kutla</button></div>`).join('');
}
window.celebrate=safe(async(id,n)=>{await openDirect(id,n);setTimeout(()=>{$('messageInput').value='Doğum günün kutlu olsun! 🎂🎉';syncComposer()},700)});
window.openBirthday=safe(async()=>{
  const {data}=await sb.from('birthdays').select('month,day').eq('user_id',user.id).maybeSingle();
  const M=['Ocak','Şubat','Mart','Nisan','Mayıs','Haziran','Temmuz','Ağustos','Eylül','Ekim','Kasım','Aralık'];
  openSheet(head('Doğum günüm','Takipçilerin o gün “Kutla” kartı görür. Yıl sorulmaz.')+`<div class="two"><select class="input" id="bdD">${Array.from({length:31},(_,i)=>`<option ${data?.day===i+1?'selected':''}>${i+1}</option>`).join('')}</select><select class="input" id="bdM">${M.map((m,i)=>`<option value="${i+1}" ${data?.month===i+1?'selected':''}>${m}</option>`).join('')}</select></div><button class="btn primary block" onclick="saveBirthday()">Kaydet</button>`);
});
window.saveBirthday=safe(async()=>{await q(sb.from('birthdays').upsert({user_id:user.id,month:+$('bdM').value,day:+$('bdD').value},{onConflict:'user_id'}));closeSheet();toast('Kaydedildi')});

/* ---------- Meydan (tüm özellikler) ---------- */
function renderHub(){
  const el=$('hubGrid');if(!el)return;
  el.innerHTML=[...TILES,...MORE.map((m,k)=>[...m,...PAL[k%PAL.length]])].map(([i,t,f,a,b])=>`<button class="ht" style="--a:${a};--b:${b}" onclick="${f}"><span>${ic(i)}</span><b>${t}</b></button>`).join('');
}
const _go=window.go;
window.go=id=>{stopMusic();_go(id);if(id==='hub')renderHub();if(id==='feed'&&user){adminInbox()}};

/* ---------- favoriler / ilgilenmiyorum ---------- */
const favs=()=>new Set(LS.get(mine('yg-favs'),[]));
const hiddenPosts=()=>new Set(LS.get(mine('yg-hideposts'),[]));
function applyFeedFilter(){
  const f=favs(),h=hiddenPosts();let shown=0;
  document.querySelectorAll('#posts>.post[data-id]').forEach(a=>{const p=postStore.get(a.dataset.id);if(!p)return;const hide=h.has(p.id)||(feedMode==='follow'&&p.user_id!==user.id&&!followingSet.has(p.user_id))||(feedMode==='fav'&&!f.has(p.user_id));a.classList.toggle('hidden',hide);if(!hide)shown++});
  $('feedNone')?.remove();
  if(!shown&&feedMode!=='all')$('posts').insertAdjacentHTML('afterend',`<div id="feedNone">${empty('star',feedMode==='fav'?'Favori yok':'Burada gönderi yok',feedMode==='fav'?'Bir gönderinin ••• menüsünden “Favorilere ekle”.':'Takip ettiklerin paylaşınca görünür.')}</div>`);
}
window.toggleFav=id=>{const f=favs();f.has(id)?f.delete(id):f.add(id);LS.set(mine('yg-favs'),[...f]);closeSheet();toast(f.has(id)?'Favorilere eklendi':'Favorilerden çıkarıldı');applyFeedFilter()};
window.hidePost=id=>{const h=hiddenPosts();h.add(id);LS.set(mine('yg-hideposts'),[...h].slice(-300));closeSheet();toast('Bu gönderi artık gösterilmeyecek');applyFeedFilter()};
const _postMenu=window.postMenu;
window.postMenu=async id=>{
  await _postMenu(id);const p=postStore.get(id);if(!p||p.user_id===user.id)return;
  $('sheetBody').insertAdjacentHTML('beforeend',`<div class="menu">${mitem('star',favs().has(p.user_id)?'Favorilerden çıkar':'Favorilere ekle','Favoriler sekmesinde görünür',`toggleFav('${p.user_id}')`)}${mitem('eye','İlgilenmiyorum','Bu gönderiyi gizle',`hidePost('${p.id}')`)}</div>`);
};

/* ---------- müzik: özgün parçalar (tarayıcıda üretilir) + kendi dosyan ---------- */
const TRACKS={
  yayla:{t:'Yayla Sabahı',bpm:84,sc:[0,2,4,7,9],root:62,prog:[0,0,3,4],w:'triangle',dr:0},
  findik:{t:'Fındık Toplama',bpm:112,sc:[0,2,3,5,7,8,10],root:57,prog:[0,5,3,4],w:'square',dr:1},
  sahil:{t:'Karadeniz Sahili',bpm:96,sc:[0,2,4,5,7,9,11],root:60,prog:[0,4,5,3],w:'sine',dr:1},
  horon:{t:'Horon Havası',bpm:152,sc:[0,1,3,5,7,8,10],root:57,prog:[0,0,1,0],w:'sawtooth',dr:2},
  gece:{t:'Gece Yolculuğu',bpm:72,sc:[0,3,5,7,10],root:55,prog:[0,3,4,3],w:'sine',dr:0},
  bayram:{t:'Bayram Neşesi',bpm:124,sc:[0,2,4,5,7,9,11],root:64,prog:[0,3,4,0],w:'triangle',dr:1},
  cay:{t:'Çay Molası',bpm:76,sc:[0,2,3,5,7,9,10],root:60,prog:[0,3,1,4],w:'triangle',dr:3},
  anadolu:{t:'Anadolu Rüzgârı',bpm:100,sc:[0,1,4,5,7,8,11],root:59,prog:[0,5,1,0],w:'square',dr:2}
};
let AC=null,mp=null,userAudio=null,playingKey=null,selMusic=null;
const hz=m=>440*Math.pow(2,(m-69)/12);
function tone(f,t,d,type,vol){const o=AC.createOscillator(),g=AC.createGain();o.type=type;o.frequency.value=f;g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(vol,t+.02);g.gain.exponentialRampToValueAtTime(.001,t+d);o.connect(g);g.connect(mp.g);o.start(t);o.stop(t+d+.05)}
function noiseHit(t,vol,freq){const n=AC.sampleRate*.07|0,b=AC.createBuffer(1,n,AC.sampleRate),d=b.getChannelData(0);for(let i=0;i<n;i++)d[i]=(Math.random()*2-1)*(1-i/n);const s=AC.createBufferSource(),f=AC.createBiquadFilter(),g=AC.createGain();s.buffer=b;f.type='highpass';f.frequency.value=freq;g.gain.value=vol;s.connect(f);f.connect(g);g.connect(mp.g);s.start(t)}
function kick(t){const o=AC.createOscillator(),g=AC.createGain();o.frequency.setValueAtTime(140,t);o.frequency.exponentialRampToValueAtTime(40,t+.15);g.gain.setValueAtTime(.5,t);g.gain.exponentialRampToValueAtTime(.001,t+.2);o.connect(g);g.connect(mp.g);o.start(t);o.stop(t+.25)}
function tickTrack(T,step,t){
  const e=60/T.bpm/2,deg=T.prog[Math.floor(step/8)%4],n=T.sc.length,p=(d,oct)=>hz(T.root+T.sc[((d%n)+n)%n]+12*(Math.floor(d/n)+oct));
  if(step%8===0){tone(p(deg,-2),t,e*7,'sine',.34);[0,2,4].forEach(k=>tone(p(deg+k,-1),t,e*8,'triangle',.055))}
  const v=Math.abs((Math.sin((step%32)*12.9898+T.bpm)*43758.5453)%1);
  if(step%2===0||v>.62)tone(p(deg+[0,2,4,1,3,5][Math.floor(v*6)],0),t,e*(v>.5?1.7:.9),T.w,T.w==='square'||T.w==='sawtooth'?.055:.15);
  if(T.dr){if(step%4===0)kick(t);if(step%4===2)noiseHit(t,.16,T.dr===3?1500:3000);if(T.dr===2&&step%2===1)noiseHit(t,.07,6000)}
}
function playTrack(key){
  const T=TRACKS[key];if(!T)return;
  AC=AC||new (window.AudioContext||window.webkitAudioContext)();AC.resume();
  const g=AC.createGain();g.gain.value=.55;g.connect(AC.destination);
  mp={g,step:0,next:AC.currentTime+.05};
  mp.timer=setInterval(()=>{while(mp&&mp.next<AC.currentTime+.3){tickTrack(T,mp.step++,mp.next);mp.next+=60/T.bpm/2}},60);
}
function stopMusic(){
  if(mp){clearInterval(mp.timer);mp.g.disconnect();mp=null}
  if(userAudio){userAudio.pause();userAudio=null}
  playingKey=null;paintMusicBtns();
}
async function playMusic(m,key){
  if(playingKey===key){stopMusic();return}
  stopMusic();playingKey=key;
  if(m.track)playTrack(m.track);
  else{const u=await signed(m.path);if(playingKey!==key||!u)return;userAudio=new Audio(u);userAudio.loop=true;userAudio.play().catch(()=>{})}
  paintMusicBtns();
}
function paintMusicBtns(){document.querySelectorAll('[data-mk]').forEach(b=>{const on=b.dataset.mk===playingKey;b.classList.toggle('on',on);const u=b.querySelector('.pp use');if(u)u.setAttribute('href',on?'#i-pause':'#i-play')})}
const musicMap=new Map(),musicAsked=new Set();
async function loadMusic(col,ids){
  const pre=col==='post_id'?'p:':'s:',need=ids.filter(i=>!musicAsked.has(pre+i));if(!need.length)return;
  need.forEach(i=>musicAsked.add(pre+i));
  const {data}=await sb.from('yg_music').select('post_id,story_id,track,path,title').in(col,need);
  (data||[]).forEach(m=>musicMap.set(pre+m[col],m));
}
window.previewTrack=k=>playMusic({track:k},'lib:'+k);
window.openMusicLib=()=>openSheet(head('Müzik','YERLİGRAM’a özel, telifsiz parçalar. Dinle, sonra paylaşımına ekle.')+`<div class="list">${Object.entries(TRACKS).map(([k,T])=>`<div class="trk"><button class="play" data-mk="lib:${k}" onclick="previewTrack('${k}')" aria-label="${T.t} dinle"><span class="pp">${ic('play','fill')}</span></button><div><b>${T.t}</b><small>${T.bpm} vuruş</small></div><button class="btn sm" onclick="useTrack('${k}','story')">Hikâye</button><button class="btn sm" onclick="useTrack('${k}','post')">Gönderi</button></div>`).join('')}</div>`,{tall:true});
window.useTrack=(k,type)=>{stopMusic();closeSheet();openComposer(type);selectMusic(k)};
window.selectMusic=k=>{selMusic=selMusic?.track===k?null:{track:k};stopMusic();if(selMusic)playMusic(selMusic,'sel');paintPickMusic()};
window.ownMusic=input=>{const f=input.files?.[0];if(!f)return;if(f.size>10*1024*1024){toastErr('Ses dosyası en fazla 10 MB olabilir.');input.value='';return}selMusic={file:f};stopMusic();paintPickMusic()};
function paintPickMusic(){
  const box=$('musicBox');if(!box)return;
  box.querySelectorAll('[data-t]').forEach(b=>b.classList.toggle('on',selMusic?.track===b.dataset.t));
  $('musicName').textContent=selMusic?.file?'♪ '+selMusic.file.name:selMusic?'♪ '+TRACKS[selMusic.track].t+' seçildi':'';
}
window.toggleMusicBox=()=>{$('musicBox').classList.toggle('hidden')};

/* ---------- oluşturucu ekleri: müzik, zamanlama, taslak, test/bağlantı/sen de ekle ---------- */
$('askPrompt').insertAdjacentHTML('afterend',`<button type="button" class="poll-toggle" id="musicToggle" onclick="toggleMusicBox()">${ic('music','sm')}<span>Müzik ekle</span></button>
<div class="poll-box hidden" id="musicBox"><div class="chips">${Object.entries(TRACKS).map(([k,T])=>`<button type="button" class="chip" data-t="${k}" onclick="selectMusic('${k}')">${T.t}</button>`).join('')}</div><label class="btn sm">Kendi ses dosyan<input type="file" accept="audio/mpeg,audio/mp4,audio/x-m4a,.mp3,.m4a" class="fileinput" onchange="ownMusic(this)"></label><small id="musicName" class="muted"></small></div>`);
$('visibility').insertAdjacentHTML('afterend',`<div class="draft-row" id="draftRow"><label>Zamanla (isteğe bağlı)<input class="input" type="datetime-local" id="schedPost"></label><button class="btn sm" type="button" onclick="draftNow()">Taslak kaydet</button></div>`);
$('stkBox').insertAdjacentHTML('beforeend',`<label class="label">Test (doğru cevabı bilene)</label><input class="input" id="qzQ" maxlength="60" placeholder="Soru" autocomplete="off"><input class="input" id="qzA" maxlength="30" placeholder="Doğru cevap" autocomplete="off"><input class="input" id="qzB" maxlength="30" placeholder="Yanlış seçenek" autocomplete="off"><input class="input" id="qzC" maxlength="30" placeholder="Yanlış seçenek (isteğe bağlı)" autocomplete="off"><label class="label">Bağlantı çıkartması</label><input class="input" id="lkUrl" placeholder="https://..." autocomplete="off"><label class="label">“Sen de ekle” çıkartması</label><input class="input" id="addP" maxlength="40" placeholder="ör. Manzaranı paylaş" autocomplete="off">`);
const _openComposer=window.openComposer;
window.openComposer=type=>{
  _openComposer(type);stopMusic();selMusic=null;paintPickMusic();$('musicBox').classList.add('hidden');
  $('musicToggle').classList.toggle('hidden',type==='text');
  $('draftRow').classList.toggle('hidden',type==='story');$('schedPost').value='';
  $('schedPost').min=localDT(new Date(Date.now()+6e4));
  ['qzQ','qzA','qzB','qzC','lkUrl','addP'].forEach(i=>$(i).value='');
};
const _closeComposer=window.closeComposer;
window.closeComposer=()=>{stopMusic();_closeComposer()};
const _readStk=readStk;
readStk=async()=>{
  const out=await _readStk();if($('stkBox').classList.contains('hidden'))return out;
  const v=i=>$(i).value.trim();
  if(v('qzQ')){if(!v('qzA')||!v('qzB'))throw new Error('Test için doğru ve yanlış cevap yaz.');out.push({kind:'quiz',data:{q:v('qzQ'),o:[v('qzA'),v('qzB'),v('qzC')].filter(Boolean)}})}
  if(v('lkUrl')){if(!/^https?:\/\/\S+$/i.test(v('lkUrl')))throw new Error('Bağlantı https:// ile başlamalı.');out.push({kind:'link',data:{url:v('lkUrl').slice(0,300)}})}
  if(v('addP'))out.push({kind:'addyours',data:{p:v('addP')}});
  return out;
};
async function ygAfterPublish(target){
  const m=selMusic;selMusic=null;stopMusic();
  if(!m||!(target?.post_id||target?.story_id))return;
  try{
    const row={...target};
    if(m.file){
      const f=m.file,aac=/m4a|mp4/i.test(f.type+f.name),path=`${user.id}/music/${crypto.randomUUID()}.${aac?'m4a':'mp3'}`;
      await q(sb.storage.from(BUCKET).upload(path,f,{contentType:aac?'audio/mp4':'audio/mpeg',cacheControl:'31536000'}));
      row.path=path;row.title=f.name.replace(/\.\w+$/,'').slice(0,60);
    }else{row.track=m.track;row.title=TRACKS[m.track].t}
    await q(sb.from('yg_music').insert(row));
  }catch(e){toastErr('Müzik eklenemedi: '+trErr(e.message))}
}
async function saveDraft(publishAt){
  if(composerType==='story')return toastErr('Hikâyeler taslağa kaydedilemez.');
  const caption=$('caption').value.trim(),visibility=$('visibility').value;
  if(!picks.length&&!caption)return toastErr('Önce bir şey ekle.');
  msg('uploadStatus','Kaydediliyor…');
  const files=[];
  for(const p of picks){
    const f=await shrink(await renderPick(p)),ext=(f.name.split('.').pop()||'bin').toLowerCase().replace(/[^a-z0-9]/g,''),path=`${user.id}/${crypto.randomUUID()}.${ext}`;
    await q(sb.storage.from(BUCKET).upload(path,f,{contentType:f.type||'application/octet-stream',cacheControl:'31536000'}));
    files.push({path,type:f.type.startsWith('video/')?'video':'image',mime:f.type,size:f.size});
  }
  await q(sb.from('post_drafts').insert({user_id:user.id,caption,visibility,post_type:composerType==='reel'?'reel':'post',files,publish_at:publishAt}));
  closeComposer();clearPick();msg('uploadStatus','');toast(publishAt?'Zamanlandı: '+trDT(publishAt):'Taslak kaydedildi');
}
window.draftNow=safe(()=>saveDraft(null));
const _publish=window.publish;
window.publish=async()=>{
  const at=$('schedPost')?.value;
  if(at&&composerType!=='story'){const d=new Date(at);if(!(d>new Date()))return toastErr('İleri bir zaman seç.');return safe(saveDraft)(d.toISOString())}
  await _publish();
};
window.openDrafts=safe(async()=>{
  const d=await q(sb.from('post_drafts').select('*').order('created_at',{ascending:false}).limit(40));
  openSheet(head('Taslaklar ve zamanlanmış')+(d.length?`<div class="list">${d.map(x=>`<div class="ygcard"><b>${esc(x.caption||'(açıklamasız)').slice(0,90)}</b><small>${x.publish_at?'⏰ '+trDT(x.publish_at):'Taslak'} · ${(x.files||[]).length} dosya${x.error?' · Hata: '+esc(x.error):''}</small><div class="acts"><button class="btn sm primary" onclick="draftPublish('${x.id}')">Şimdi paylaş</button><button class="btn sm" onclick="draftDel('${x.id}')">Sil</button></div></div>`).join('')}</div>`:empty('timer','Taslak yok','Paylaşırken “Taslak kaydet” ya da bir zaman seç.')),{tall:true});
});
window.draftPublish=safe(async id=>{
  const d=await q(sb.from('post_drafts').select('*').eq('id',id).single());
  const post=await q(sb.from('posts').insert({user_id:user.id,caption:d.caption,visibility:d.visibility,post_type:d.post_type}).select().single());
  for(const f of d.files||[])await q(sb.from('media_assets').insert({owner_id:user.id,object_path:f.path,media_type:f.type,mime_type:f.mime||'application/octet-stream',size_bytes:f.size||0,visibility:d.visibility,post_id:post.id}));
  await q(sb.from('post_drafts').delete().eq('id',id));toast('Paylaşıldı!');loadFeed();openDrafts();
});
window.draftDel=safe(async id=>{
  const d=await q(sb.from('post_drafts').select('files').eq('id',id).single());
  await q(sb.from('post_drafts').delete().eq('id',id));
  const paths=(d.files||[]).map(f=>f.path);if(paths.length)await sb.storage.from(BUCKET).remove(paths);openDrafts();
});

/* ---------- akış / klip / hikâye süslemeleri ---------- */
async function decorateFeed(){
  const arts=[...document.querySelectorAll('#posts>.post[data-id]')];
  await loadMusic('post_id',arts.map(a=>a.dataset.id));
  arts.forEach(a=>{
    const m=musicMap.get('p:'+a.dataset.id);if(!m||a.querySelector('.mpill'))return;
    const b=document.createElement('button');b.className='mpill';b.dataset.mk='p:'+a.dataset.id;
    b.innerHTML=`${ic('music','sm')}<span>${esc(m.title||'Müzik')}</span><span class="pp">${ic('play','sm fill')}</span>`;
    b.onclick=e=>{e.stopPropagation();playMusic(m,b.dataset.mk)};
    (a.querySelector('.pmedia')||a.querySelector('.phead')).appendChild(b);
  });
  applyFeedFilter();
  if(LS.get('yg-saver',false))document.querySelectorAll('#posts video').forEach(v=>v.preload='none');
}
async function decorateReels(){
  const cards=[...document.querySelectorAll('#reelList .reel-card')];
  await loadMusic('post_id',cards.map(c=>c.dataset.id));
  cards.forEach(c=>{const m=musicMap.get('p:'+c.dataset.id),s=c.querySelector('.reel-audio span');if(m&&s)s.textContent=m.title||'Müzik';if(LS.get('yg-saver',false))c.querySelector('video').preload='none'});
}
document.addEventListener('play',e=>{const v=e.target;if(!v.classList?.contains('reel-video'))return;const id=v.closest('.reel-card')?.dataset.id,m=musicMap.get('p:'+id);if(m){v.muted=true;if(playingKey!=='r:'+id)playMusic(m,'r:'+id)}else if(playingKey?.startsWith('r:'))stopMusic()},true);
document.addEventListener('pause',e=>{const v=e.target;if(v.classList?.contains('reel-video')&&playingKey==='r:'+v.closest('.reel-card')?.dataset.id)stopMusic()},true);
const _loadStories=loadStories;
loadStories=async()=>{await _loadStories();await loadMusic('story_id',(window.storyCache||[]).map(s=>s.id))};
const EXTRA=['quiz','link','addyours'];
function extraStickers(s,list){
  return `<div class="stks2">${list.map(k=>{const d=k.data||{};
    if(k.kind==='quiz'){const o=(d.o||[]).map((t,i)=>[t,i===0]).sort((a,b)=>hashStr(s.id+a[0])-hashStr(s.id+b[0]));return `<div class="stk qz"><small>${esc(d.q||'')}</small>${o.map(([t,ok])=>`<button data-ok="${ok?1:0}" onclick="quizPick(this)">${esc(t)}</button>`).join('')}</div>`}
    if(k.kind==='link'&&/^https?:\/\//i.test(d.url||'')){let h='Bağlantı';try{h=new URL(d.url).hostname.replace(/^www\./,'')}catch{}return `<a class="stk lk" href="${esc(d.url)}" target="_blank" rel="noopener noreferrer" onclick="pauseStory()">🔗 ${esc(h)}</a>`}
    if(k.kind==='addyours')return `<button class="stk ay" data-p="${esc(d.p||'')}" onclick="addYours(this.dataset.p)">➕ Sen de ekle<small>${esc(d.p||'')}</small></button>`;
    return ''}).join('')}</div>`;
}
window.quizPick=b=>{pauseStory();b.parentElement.querySelectorAll('button').forEach(x=>{x.disabled=true;if(x.dataset.ok==='1')x.classList.add('ok')});if(b.dataset.ok!=='1')b.classList.add('no');else toast('Doğru! 🎉')};
window.addYours=p=>{closeStory();openComposer('story');$('stkBox').classList.remove('hidden');$('stkToggle').classList.add('on');$('addP').value=p};
const _showStory=showStory;
showStory=()=>{
  const s=sv.list[sv.i],all=s?storyStk.get(s.id)||[]:[],extra=all.filter(k=>EXTRA.includes(k.kind));
  if(extra.length)storyStk.set(s.id,all.filter(k=>!EXTRA.includes(k.kind)));
  _showStory();
  if(extra.length)storyStk.set(s.id,all);
  if(!s||!$('storyViewer').classList.contains('show'))return;
  const box=$('storyBox'),own=s.user_id===user.id;
  if(extra.length&&!s.hl)box.insertAdjacentHTML('beforeend',extraStickers(s,extra));
  if(!own&&!s.hl)box.insertAdjacentHTML('beforeend',`<div class="qrx">${['😂','😮','😍','😢','👏','🔥'].map(e=>`<button onclick="quickReact('${s.id}','${e}')">${e}</button>`).join('')}</div>`);
  const m=musicMap.get('s:'+s.id);
  if(m){
    const b=document.createElement('button');b.className='smusic';b.dataset.mk='s:'+s.id;b.innerHTML=`${ic('music','sm')}<span>${esc(m.title||'Müzik')}</span>`;
    b.onclick=()=>playMusic(m,b.dataset.mk);box.appendChild(b);
    const v=box.querySelector('video');if(v)v.muted=true;
    if(playingKey!=='s:'+s.id)playMusic(m,'s:'+s.id);else paintMusicBtns();
  }else if(playingKey?.startsWith('s:'))stopMusic();
};
window.quickReact=(id,e)=>{const i=$('svReply');if(!i)return;pauseStory();i.value=e;replyStory(id)};
const _closeStory=window.closeStory;
window.closeStory=()=>{if(playingKey?.startsWith('s:'))stopMusic();_closeStory()};

/* ---------- klipte basılı tut: 2x ---------- */
let lpT=null,lpOn=false;
document.addEventListener('pointerdown',e=>{const h=e.target.closest?.('.reel-hit');if(!h)return;const v=h.parentElement.querySelector('video');lpOn=false;lpT=setTimeout(()=>{lpOn=true;v.playbackRate=2;h.classList.add('x2')},350)},true);
['pointerup','pointercancel'].forEach(t=>document.addEventListener(t,()=>{clearTimeout(lpT);if(!lpOn)return;document.querySelectorAll('#reelList video').forEach(v=>v.playbackRate=1);document.querySelectorAll('.reel-hit.x2').forEach(h=>h.classList.remove('x2'));setTimeout(()=>lpOn=false,60)},true));
document.addEventListener('click',e=>{if(lpOn&&e.target.closest?.('.reel-hit')){e.stopPropagation();e.preventDefault()}},true);
document.addEventListener('contextmenu',e=>{if(e.target.closest?.('.reel-card'))e.preventDefault()});

/* ---------- canlı odalar (WebRTC + Realtime) ---------- */
let lobby=null,vr=null;
function getLobby(){
  if(lobby)return lobby;
  lobby=sb.channel('yg-lobby',{config:{presence:{key:user.id}}});
  lobby.on('presence',{event:'sync'},()=>paintLobby()).subscribe(s=>{if(s==='SUBSCRIBED'&&vr)lobby.track(vr.meta)});
  return lobby;
}
function paintLobby(){
  const el=$('lobbyList');if(!el||!lobby)return;
  const map=new Map();
  for(const arr of Object.values(lobby.presenceState()))for(const m of arr){if(!m.room)continue;const r=map.get(m.room)||{id:m.room,title:m.title,video:m.video,host:m.host,people:[]};r.people.push(m.name);map.set(m.room,r)}
  el.innerHTML=map.size?[...map.values()].map(r=>`<div class="ygcard lroom"><span class="live">CANLI</span><div><b>${esc(r.title||'Oda')}</b><small>${r.video?'📹':'🎙️'} @${esc(r.host||'?')} · ${r.people.length} kişi: ${esc(r.people.slice(0,4).join(', '))}</small></div><button class="btn sm primary" data-id="${esc(r.id)}" data-t="${esc(r.title||'')}" data-v="${r.video?1:0}" data-h="${esc(r.host||'')}" onclick="joinFromLobby(this)">Katıl</button></div>`).join(''):empty('mic','Şu an açık oda yok','İlk odayı sen aç.');
}
window.openRooms=()=>{getLobby();openSheet(head('Canlı odalar','Sesli ya da görüntülü oda aç; herkes katılabilir, en fazla 8 kişi.')+`<div id="lobbyList" class="list"></div><input class="input" id="roomTitle" maxlength="40" placeholder="Oda başlığı (ör. Akşam sohbeti)"><div class="sheet-actions"><button class="btn" onclick="createRoom(false)">${ic('mic','sm')}Sesli aç</button><button class="btn primary" onclick="createRoom(true)">${ic('video','sm')}Görüntülü aç</button></div>`,{tall:true});paintLobby()};
window.createRoom=video=>{const title=$('roomTitle').value.trim()||profile.username+' odası';closeSheet();joinRoom(Math.random().toString(36).slice(2,10),{title,video,host:profile.username})};
window.joinFromLobby=b=>{closeSheet();joinRoom(b.dataset.id,{title:b.dataset.t,video:b.dataset.v==='1',host:b.dataset.h})};
async function joinRoom(id,info){
  if(vr)await leaveRoom();
  let stream;
  try{stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true},video:info.video?{facingMode:'user',width:{ideal:480}}:false})}
  catch{toastErr(info.video?'Kamera ve mikrofon izni gerekli.':'Mikrofon izni gerekli.');return}
  vr={id,info,stream,peers:new Map(),members:new Map(),muted:false,cam:true,hand:false,meta:{room:id,title:info.title,video:info.video,host:info.host,name:profile.username}};
  getLobby().track(vr.meta);
  const d=document.createElement('div');d.id='ygRoom';
  d.innerHTML=`<div class="vr-head"><div><span class="live">CANLI</span><b>${esc(info.title)}</b><small id="vrCount"></small></div><button class="icon-btn" onclick="leaveRoom()" aria-label="Odadan çık">${ic('close')}</button></div><div class="vr-grid" id="vrGrid"></div><div class="vr-chat" id="vrChat"></div><div class="vr-say"><input class="input" id="vrMsg" maxlength="200" placeholder="Odaya yaz…" onkeydown="if(event.key==='Enter')vrSay()"><button class="btn primary" onclick="vrSay()">${ic('send','sm')}</button></div><div class="vr-ctl"><button id="vrMic" onclick="vrMute()" aria-label="Mikrofon">${ic('mic')}</button>${info.video?`<button id="vrCam" onclick="vrCamera()" aria-label="Kamera">${ic('video')}</button>`:''}<button id="vrHand" onclick="vrRaise()" aria-label="El kaldır">✋</button><button onclick="vrReact('❤️')">❤️</button><button onclick="vrReact('👏')">👏</button><button onclick="vrReact('😂')">😂</button><button class="end" onclick="leaveRoom()" aria-label="Çık">${ic('phone')}</button></div>`;
  document.body.appendChild(d);
  const ch=sb.channel('yg-room-'+id,{config:{presence:{key:user.id},broadcast:{self:false}}});vr.ch=ch;
  ch.on('broadcast',{event:'sig'},({payload})=>onSignal(payload).catch(()=>{}))
    .on('broadcast',{event:'chat'},({payload})=>vrAddMsg(payload))
    .on('broadcast',{event:'react'},({payload})=>floatEmoji(payload.e))
    .on('presence',{event:'sync'},()=>{if(!vr)return;vr.members=new Map(Object.entries(ch.presenceState()).map(([k,v])=>[k,v[v.length-1]]));vrPaint()})
    .on('presence',{event:'leave'},({key})=>{if(vr&&!ch.presenceState()[key])vrDrop(key)})
    .subscribe(async s=>{if(s!=='SUBSCRIBED'||!vr)return;await ch.track({name:profile.username,muted:false,hand:false});ch.send({type:'broadcast',event:'sig',payload:{from:user.id,type:'hello'}})});
  vrPaint();
}
function vrSigSend(to,type,data){vr?.ch.send({type:'broadcast',event:'sig',payload:{from:user.id,to,type,data:data?.toJSON?data.toJSON():data}})}
function vrPeer(id){
  let p=vr.peers.get(id);if(p)return p;
  const pc=new RTCPeerConnection(RTC_CONFIG);p={pc,wait:[],stream:null};vr.peers.set(id,p);
  vr.stream.getTracks().forEach(t=>pc.addTrack(t,vr.stream));
  pc.onicecandidate=e=>{if(e.candidate)vrSigSend(id,'ice',e.candidate)};
  pc.ontrack=e=>{p.stream=e.streams[0];vrPaint()};
  pc.onconnectionstatechange=()=>{if(pc.connectionState==='failed')vrDrop(id)};
  return p;
}
function vrDrop(id){const p=vr?.peers.get(id);if(p){p.pc.close();vr.peers.delete(id)}vrPaint()}
async function onSignal(m){
  if(!vr||(m.to&&m.to!==user.id))return;
  const id=m.from;
  if(m.type==='hello'){if(vr.peers.has(id))vrDrop(id);if(vr.peers.size>=7)return;const p=vrPeer(id);await p.pc.setLocalDescription(await p.pc.createOffer());vrSigSend(id,'offer',p.pc.localDescription);return}
  if(m.type==='ice'){const p=vrPeer(id);if(p.pc.remoteDescription)p.pc.addIceCandidate(m.data).catch(()=>{});else p.wait.push(m.data);return}
  const p=m.type==='offer'?vrPeer(id):vr.peers.get(id);if(!p)return;
  await p.pc.setRemoteDescription(m.data);
  for(const c of p.wait.splice(0))p.pc.addIceCandidate(c).catch(()=>{});
  if(m.type==='offer'){await p.pc.setLocalDescription(await p.pc.createAnswer());vrSigSend(id,'answer',p.pc.localDescription)}
}
function vrPaint(){
  const g=$('vrGrid');if(!vr||!g)return;
  const ids=new Set([user.id,...vr.members.keys()]);
  g.querySelectorAll('[data-uid]').forEach(t=>{if(!ids.has(t.dataset.uid))t.remove()});
  for(const id of ids){
    const me=id===user.id,info=me?{name:profile.username,muted:vr.muted,hand:vr.hand}:vr.members.get(id)||{};
    let t=g.querySelector(`[data-uid="${id}"]`);
    if(!t){t=document.createElement('div');t.className='vr-tile'+(me?' me':'');t.dataset.uid=id;t.innerHTML=`<div class="vr-av">${avatar(info.name||'?',72)}</div><video autoplay playsinline ${me?'muted':''}></video><span class="vr-name"></span>`;g.appendChild(t);if(me)t.querySelector('video').muted=true}
    const s=me?vr.stream:vr.peers.get(id)?.stream,v=t.querySelector('video');
    if(s&&v.srcObject!==s){v.srcObject=s;v.play?.().catch(()=>{})}
    t.classList.toggle('novideo',!vr.info.video||(me&&!vr.cam));
    t.querySelector('.vr-name').textContent=(info.hand?'✋ ':'')+(info.muted?'🔇 ':'')+'@'+(info.name||'?')+(info.name===vr.info.host?' ★':'');
  }
  g.dataset.n=Math.min(ids.size,4);$('vrCount').textContent=ids.size+' kişi';
}
function vrTrack(){vr.ch.track({name:profile.username,muted:vr.muted,hand:vr.hand});vrPaint()}
window.vrMute=()=>{vr.muted=!vr.muted;vr.stream.getAudioTracks().forEach(t=>t.enabled=!vr.muted);$('vrMic').classList.toggle('off',vr.muted);$('vrMic').innerHTML=ic(vr.muted?'micoff':'mic');vrTrack()};
window.vrCamera=()=>{vr.cam=!vr.cam;vr.stream.getVideoTracks().forEach(t=>t.enabled=vr.cam);$('vrCam').classList.toggle('off',!vr.cam);$('vrCam').innerHTML=ic(vr.cam?'video':'camoff');vrPaint()};
window.vrRaise=()=>{vr.hand=!vr.hand;$('vrHand').classList.toggle('on',vr.hand);vrTrack()};
window.vrSay=()=>{const t=$('vrMsg').value.trim();if(!t||!vr)return;const m={n:profile.username,t};vr.ch.send({type:'broadcast',event:'chat',payload:m});vrAddMsg(m);$('vrMsg').value=''};
function vrAddMsg(m){const c=$('vrChat');if(!c)return;c.insertAdjacentHTML('beforeend',`<p><b>@${esc(String(m.n||'').slice(0,30))}</b> ${esc(String(m.t||'').slice(0,200))}</p>`);while(c.children.length>40)c.firstChild.remove();c.scrollTop=c.scrollHeight}
window.vrReact=e=>{vr?.ch.send({type:'broadcast',event:'react',payload:{e}});floatEmoji(e)};
function floatEmoji(e){const r=$('ygRoom');if(!r)return;const s=document.createElement('span');s.className='floaty';s.textContent=String(e).slice(0,4);s.style.left=(10+Math.random()*75)+'%';r.appendChild(s);setTimeout(()=>s.remove(),2200)}
async function leaveRoom(){
  if(!vr)return;const v=vr;vr=null;
  v.stream.getTracks().forEach(t=>t.stop());v.peers.forEach(p=>p.pc.close());
  $('ygRoom')?.remove();try{await sb.removeChannel(v.ch);await lobby?.untrack()}catch{}
}
window.leaveRoom=leaveRoom;

/* ---------- Mahalle panosu ---------- */
let bKind='mahalle',bDist=false;
const BK={mahalle:['Mahalle','Komşularına sor, haber ver…'],imece:['İmece','Ne için yardım lazım? (ör. Cumartesi fındık toplanacak)'],ilan:['İlan','Satılık, kiralık, kayıp, bulunan…']};
window.openBoard=()=>{
  openSheet(head('Mahalle','İlçene göre duyuru, imece ve ilan.')+`<div class="chips" id="bKinds">${Object.entries(BK).map(([k,[l]])=>`<button class="chip" data-k="${k}" onclick="boardKind('${k}')">${l}</button>`).join('')}<button class="chip" id="bOnly" onclick="boardOnly()">Sadece ilçem</button></div><div class="ygcard"><input class="input" id="bDistrict" maxlength="40" placeholder="İlçe / mahalle" value="${esc(LS.get(mine('yg-district'),''))}"><textarea class="input" id="bBody" rows="2" maxlength="500"></textarea><button class="btn primary block" onclick="boardPost()">Paylaş</button></div><div id="bList" class="list"></div>`,{tall:true});
  boardKind(bKind);
};
window.boardKind=k=>{bKind=k;document.querySelectorAll('#bKinds [data-k]').forEach(b=>b.classList.toggle('on',b.dataset.k===k));$('bBody').placeholder=BK[k][1];loadBoard()};
window.boardOnly=()=>{if(!LS.get(mine('yg-district'),''))return toastErr('Önce ilçeni yaz ve bir paylaşım yap.');bDist=!bDist;loadBoard()};
const loadBoard=safe(async()=>{
  $('bOnly').classList.toggle('on',bDist);
  let qy=sb.from('yg_board').select('id,user_id,district,body,created_at').eq('kind',bKind).order('created_at',{ascending:false}).limit(60);
  if(bDist)qy=qy.ilike('district',LS.get(mine('yg-district'),''));
  const d=await q(qy),un=await unames(d.map(x=>x.user_id)),el=$('bList');if(!el)return;
  el.innerHTML=d.map(x=>`<div class="ygcard"><div class="row">${avatar(un[x.user_id]||'?',34)}<div class="grow"><b>@${esc(un[x.user_id]||'?')}</b><small>${esc(x.district)} · ${timeAgo(x.created_at)}</small></div></div><p>${esc(x.body)}</p><div class="acts">${x.user_id===user.id?`<button class="btn sm" onclick="boardDel('${x.id}')">Sil</button>`:`<button class="btn sm" data-id="${x.user_id}" data-n="${esc(un[x.user_id]||'')}" onclick="closeSheet();openDirect(this.dataset.id,this.dataset.n)">${ic('chat','sm')}Mesaj at</button>`}</div></div>`).join('')||empty('town','Henüz bir şey yok','İlk paylaşımı sen yap.');
});
window.boardPost=safe(async()=>{const district=$('bDistrict').value.trim(),body=$('bBody').value.trim();if(district.length<2||body.length<2)return toastErr('İlçe ve yazı gerekli.');await q(sb.from('yg_board').insert({user_id:user.id,kind:bKind,district,body}));LS.set(mine('yg-district'),district);$('bBody').value='';toast('Paylaşıldı');loadBoard()});
window.boardDel=safe(async id=>{await q(sb.from('yg_board').delete().eq('id',id));loadBoard()});

/* ---------- yayın kanalları ---------- */
window.openChannels=safe(async()=>{
  const [ch,mem]=await Promise.all([q(sb.from('yg_channels').select('*').order('created_at',{ascending:false}).limit(60)),q(sb.from('yg_channel_members').select('channel_id,user_id').limit(3000))]);
  const count={},joined=new Set();for(const m of mem){count[m.channel_id]=(count[m.channel_id]||0)+1;if(m.user_id===user.id)joined.add(m.channel_id)}
  ch.sort((a,b)=>(joined.has(b.id)||b.owner_id===user.id)-(joined.has(a.id)||a.owner_id===user.id));
  openSheet(head('Kanallar','Kanal sahibi yazar, takipçiler okur ve tepki verir.')+`<div class="list">${ch.map(c=>`<button class="ygcard chrow" onclick="openChannel('${c.id}')">${avatar(c.name,42)}<div class="grow"><b>${esc(c.name)}</b><small>${count[c.id]||0} takipçi${c.owner_id===user.id?' · senin kanalın':joined.has(c.id)?' · takiptesin':''}</small></div><span class="chev">›</span></button>`).join('')||empty('megaphone','Henüz kanal yok')}</div><div class="ygcard"><b>Kanal aç</b><input class="input" id="chName" maxlength="40" placeholder="Kanal adı"><input class="input" id="chAbout" maxlength="200" placeholder="Ne hakkında?"><button class="btn primary block" onclick="newChannel()">Aç</button></div>`,{tall:true});
});
window.newChannel=safe(async()=>{const name=$('chName').value.trim(),about=$('chAbout').value.trim();if(name.length<3)return toastErr('Kanal adı en az 3 harf.');const c=await q(sb.from('yg_channels').insert({name,about}).select().single());openChannel(c.id)});
window.openChannel=safe(async id=>{
  const c=await q(sb.from('yg_channels').select('*').eq('id',id).single());
  const posts=await q(sb.from('yg_channel_posts').select('*').eq('channel_id',id).order('created_at',{ascending:false}).limit(60));
  const rx=posts.length?await q(sb.from('yg_channel_reactions').select('post_id,user_id,emoji').in('post_id',posts.map(p=>p.id))):[];
  const {data:j}=await sb.from('yg_channel_members').select('channel_id').eq('channel_id',id).eq('user_id',user.id).maybeSingle();
  const own=c.owner_id===user.id;
  const rxBar=p=>`<div class="rxbar">${['❤️','👍','😂','🤲','🔥'].map(e=>{const l=rx.filter(r=>r.post_id===p.id&&r.emoji===e),me=l.some(r=>r.user_id===user.id);return `<button class="${me?'on':''}" onclick="chReact('${p.id}','${e}','${id}',${me})">${e}${l.length?' '+l.length:''}</button>`}).join('')}</div>`;
  openSheet(`<button class="btn sm" onclick="openChannels()">${ic('back','sm')}Kanallar</button>`+head(esc(c.name),esc(c.about))+(own?`<div class="ygcard"><textarea class="input" id="chBody" rows="3" maxlength="1000" placeholder="Takipçilerine yaz…"></textarea><div class="acts"><button class="btn primary" onclick="chPost('${id}')">Yayınla</button><button class="btn" onclick="chRemove('${id}')">Kanalı sil</button></div></div>`:`<button class="btn ${j?'':'primary'} block" onclick="chJoin('${id}',${!!j})">${j?'Takibi bırak':'Takip et'}</button>`)+`<div class="list">${posts.map(p=>`<div class="ygcard chpost"><p>${rich(p.body)}</p><small>${timeAgo(p.created_at)}${own?` · <a onclick="chDelPost('${p.id}','${id}')">sil</a>`:''}</small>${rxBar(p)}</div>`).join('')||empty('megaphone','Henüz yazı yok')}</div>`,{tall:true});
});
window.chJoin=safe(async(id,on)=>{await q(on?sb.from('yg_channel_members').delete().eq('channel_id',id).eq('user_id',user.id):sb.from('yg_channel_members').insert({channel_id:id}));openChannel(id)});
window.chPost=safe(async id=>{const body=$('chBody').value.trim();if(!body)return;await q(sb.from('yg_channel_posts').insert({channel_id:id,body}));openChannel(id)});
window.chReact=safe(async(pid,emoji,cid,was)=>{await q(was?sb.from('yg_channel_reactions').delete().eq('post_id',pid).eq('user_id',user.id):sb.from('yg_channel_reactions').upsert({post_id:pid,user_id:user.id,emoji},{onConflict:'post_id,user_id'}));openChannel(cid)});
window.chDelPost=safe(async(pid,cid)=>{await q(sb.from('yg_channel_posts').delete().eq('id',pid));openChannel(cid)});
window.chRemove=safe(async id=>{if(!await askConfirm({title:'Kanal silinsin mi?',text:'Yazılar da silinir.',ok:'Sil',danger:true}))return;await q(sb.from('yg_channels').delete().eq('id',id));openChannels()});

/* ---------- sohbet listesi, etkinlik, oyun, zamanlı mesaj ---------- */
async function myChats(){
  const rows=await q(sb.from('chat_members').select('room_id,chat_rooms(room_type,title)').eq('user_id',user.id));
  const ids=rows.map(r=>r.room_id);
  const others=ids.length?await q(sb.from('chat_members').select('room_id,user_id').in('room_id',ids).neq('user_id',user.id)):[];
  const un=await unames(others.map(o=>o.user_id));
  return rows.map(r=>({id:r.room_id,name:r.chat_rooms?.room_type==='group'?(r.chat_rooms.title||'Grup'):'@'+(un[others.find(o=>o.room_id===r.room_id)?.user_id]||'?')}));
}
const chatSelect=(id,chats,sel)=>`<select class="input" id="${id}">${chats.map(c=>`<option value="${c.id}" ${c.id===sel?'selected':''}>${esc(c.name)}</option>`).join('')}</select>`;
window.openEvents=safe(async roomId=>{
  let qy=sb.from('events').select('*').gte('starts_at',new Date(Date.now()-864e5).toISOString()).order('starts_at').limit(50);
  if(roomId)qy=qy.eq('room_id',roomId);
  const [ev,chats]=await Promise.all([q(qy),myChats()]);
  const rs=ev.length?await q(sb.from('event_rsvps').select('*').in('event_id',ev.map(e=>e.id))):[];
  const cn=Object.fromEntries(chats.map(c=>[c.id,c.name]));
  openSheet(head('Etkinlikler','Sohbetindekilerle buluşma planla.')+`<div class="list">${ev.map(e=>{const l=rs.filter(r=>r.event_id===e.id),me=l.find(r=>r.user_id===user.id)?.answer;return `<div class="ygcard"><div class="row"><span class="datebox"><b>${new Date(e.starts_at).getDate()}</b><small>${new Date(e.starts_at).toLocaleDateString('tr-TR',{month:'short'})}</small></span><div class="grow"><b>${esc(e.title)}</b><small>${trDT(e.starts_at)}${e.place?' · '+esc(e.place):''} · ${esc(cn[e.room_id]||'')}</small></div></div><div class="acts">${[['yes','Geliyorum'],['maybe','Belki'],['no','Gelemem']].map(([k,l2])=>`<button class="btn sm ${me===k?'primary':''}" onclick="rsvp('${e.id}','${k}')">${l2} ${l.filter(r=>r.answer===k).length||''}</button>`).join('')}${e.creator_id===user.id?`<button class="btn sm" onclick="evDel('${e.id}')">Sil</button>`:''}</div></div>`}).join('')||empty('cal','Yaklaşan etkinlik yok')}</div>${chats.length?`<div class="ygcard"><b>Yeni etkinlik</b>${chatSelect('evRoom',chats,roomId)}<input class="input" id="evTitle" maxlength="80" placeholder="Ne yapılacak?"><input class="input" id="evPlace" maxlength="120" placeholder="Nerede?"><input class="input" type="datetime-local" id="evAt"><button class="btn primary block" onclick="newEvent()">Oluştur</button></div>`:'<p class="muted">Etkinlik için önce bir sohbet başlat.</p>'}`,{tall:true});
});
window.rsvp=safe(async(id,answer)=>{await q(sb.from('event_rsvps').upsert({event_id:id,user_id:user.id,answer},{onConflict:'event_id,user_id'}));openEvents()});
window.evDel=safe(async id=>{await q(sb.from('events').delete().eq('id',id));openEvents()});
window.newEvent=safe(async()=>{const room_id=$('evRoom').value,title=$('evTitle').value.trim(),place=$('evPlace').value.trim(),at=$('evAt').value;if(!title||!at)return toastErr('Başlık ve zaman gerekli.');await q(sb.from('events').insert({room_id,creator_id:user.id,title,place,starts_at:new Date(at).toISOString()}));toast('Etkinlik oluşturuldu');openEvents()});

const GN={xox:'XOX',dort:'Dört Taş'};
let gameTimer=null;
async function sendText(t){const enc=await encryptText(buildBody({text:t}));await q(sb.from('chat_messages').insert({room_id:activeRoom,sender_id:user.id,...enc}));await loadMessages(true)}
window.openGames=safe(async()=>{
  const [gs,chats]=await Promise.all([q(sb.from('chat_games').select('*').order('updated_at',{ascending:false}).limit(20)),myChats()]);
  const cn=Object.fromEntries(chats.map(c=>[c.id,c.name]));
  openSheet(head('Oyunlar','Sohbetindeki biriyle sırayla oyna.')+(chats.length?`<div class="ygcard">${chatSelect('gmRoom',chats,inChat()?activeRoom:null)}<div class="acts"><button class="btn primary" onclick="newGame('xox')">✕◯ XOX</button><button class="btn primary" onclick="newGame('dort')">🔴 Dört Taş</button></div></div>`:'<p class="muted">Oyun için önce bir sohbet başlat.</p>')+`<div class="list">${gs.map(g=>`<button class="ygcard chrow" onclick="openGame('${g.id}')"><span class="big">${g.kind==='xox'?'✕◯':'🔴'}</span><div class="grow"><b>${GN[g.kind]||g.kind} · ${esc(cn[g.room_id]||'')}</b><small>${g.winner?'Bitti':'Devam ediyor'} · ${timeAgo(g.updated_at)}</small></div><span class="chev">›</span></button>`).join('')}</div>`,{tall:true});
});
window.chatGames=()=>openSheet(head('Oyun oyna',esc(activePeerName||''))+`<div class="sheet-actions"><button class="btn primary" onclick="newGame('xox')">✕◯ XOX</button><button class="btn primary" onclick="newGame('dort')">🔴 Dört Taş</button></div><button class="btn block" onclick="openGames()">Devam eden oyunlar</button>`);
window.newGame=safe(async(kind,room)=>{
  const r=room||$('gmRoom')?.value||activeRoom;if(!r)return toastErr('Önce bir sohbet seç.');
  const id=await q(sb.rpc('yg_game_new',{p_room:r,p_kind:kind}));
  if(inChat()&&r===activeRoom&&roomAesKey)sendText(`🎮 ${GN[kind]} oynayalım mı? Sohbet menüsünden “Oyun”a dokun.`).catch(()=>{});
  openGame(id);
});
window.openGame=safe(async id=>{
  clearInterval(gameTimer);openSheet('<div id="gameBox"><div class="skel" style="height:200px"></div></div>');await paintGame(id);
  gameTimer=setInterval(()=>{if(!$('gameBox')||!$('sheet').classList.contains('show')){clearInterval(gameTimer);return}paintGame(id).catch(()=>{})},2000);
});
async function paintGame(id){
  const g=await q(sb.from('chat_games').select('*').eq('id',id).single()),un=await unames([g.x_user,g.o_user]),box=$('gameBox');if(!box)return;
  const meTurn=!g.winner&&(g.turn==='X'?g.x_user===user.id:g.x_user!==user.id&&(!g.o_user||g.o_user===user.id));
  const won=g.winner==='X'?g.x_user:g.o_user;
  const status=g.winner?(g.winner==='-'?'Berabere':won===user.id?'Kazandın 🎉':'Bu el rakibin'):meTurn?'Sıra sende':'Rakip bekleniyor…';
  const cells=[...g.board].map((c,i)=>g.kind==='xox'?`<button class="gc ${c==='.'?'':c}" ${meTurn&&c==='.'?'':'disabled'} onclick="gameMove('${id}',${i})">${c==='.'?'':c==='X'?'✕':'◯'}</button>`:`<button class="dc ${c==='.'?'':c}" ${meTurn?'':'disabled'} onclick="gameMove('${id}',${i%7})" aria-label="Sütun ${i%7+1}"></button>`).join('');
  box.innerHTML=head(`${GN[g.kind]} · ${status}`,`✕ @${esc(un[g.x_user]||'?')} — ◯ ${g.o_user?'@'+esc(un[g.o_user]||'?'):'rakip bekleniyor'}`)+`<div class="board ${g.kind}">${cells}</div>${g.winner?`<button class="btn primary block" onclick="newGame('${g.kind}','${g.room_id}')">Tekrar oyna</button>`:''}`;
}
window.gameMove=safe(async(id,c)=>{await q(sb.rpc('yg_game_move',{p_game:id,p_cell:c}));await paintGame(id)});

window.openScheduled=safe(async()=>{
  if(!inChat()||!roomAesKey)return toastErr('Sohbeti aç.');
  const d=await q(sb.from('chat_scheduled').select('id,ciphertext,nonce,send_at,error').eq('room_id',activeRoom).order('send_at'));
  const rows=await Promise.all(d.map(async r=>{const x=await decryptText(r,roomAesKey);return {...r,t:x.err?x.text:parsePayload(x.text).text}}));
  openSheet(head('Mesaj zamanla','Seçtiğin saatte şifreli olarak gönderilir.')+`<textarea class="input" id="schedText" rows="2" maxlength="1000" placeholder="Mesajın"></textarea><input class="input" type="datetime-local" id="schedAt" value="${localDT(new Date(Date.now()+36e5))}"><button class="btn primary block" onclick="schedSend()">Zamanla</button><div class="list">${rows.map(r=>`<div class="ygcard row"><div class="grow"><b>${esc(r.t)}</b><small>⏰ ${trDT(r.send_at)}${r.error?' · '+esc(r.error):''}</small></div><button class="btn sm" onclick="schedDel('${r.id}')">Sil</button></div>`).join('')}</div>`,{tall:true});
});
window.schedSend=safe(async()=>{const t=$('schedText').value.trim(),at=new Date($('schedAt').value);if(!t||!(at>new Date()))return toastErr('Mesaj yaz ve ileri bir zaman seç.');const enc=await encryptText(buildBody({text:t}));await q(sb.from('chat_scheduled').insert({room_id:activeRoom,sender_id:user.id,...enc,send_at:at.toISOString()}));toast('Zamanlandı: '+trDT(at));openScheduled()});
window.schedDel=safe(async id=>{await q(sb.from('chat_scheduled').delete().eq('id',id));openScheduled()});

/* ---------- duvar kâğıdı ---------- */
const star=(c)=>`url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='72' height='72' fill='none' stroke='${c}' stroke-width='1'><rect x='18' y='18' width='36' height='36'/><rect x='18' y='18' width='36' height='36' transform='rotate(45 36 36)'/><circle cx='36' cy='36' r='7'/></svg>`)}")`;
const WPS={cini:['Çini',`${star('rgba(245,200,95,.22)')},linear-gradient(160deg,#0b1a3a,#10305c)`],gece:['Gece','linear-gradient(160deg,#0f172a,#312e81)'],safak:['Şafak','linear-gradient(160deg,#4a1d3f,#c2410c)'],orman:['Yayla',`${star('rgba(255,255,255,.08)')},linear-gradient(160deg,#052e16,#166534)`],deniz:['Deniz','linear-gradient(160deg,#083344,#0e7490)'],gul:['Gül','linear-gradient(160deg,#4c0519,#9f1239)']};
const wpData=()=>LS.get(mine('yg-wp'),{g:'',r:{}});
function applyWall(){
  const box=$('chatMessages');if(!box||!user)return;const w=wpData(),v=w.r?.[activeRoom]??w.g;
  box.style.background=v?(v.startsWith('data:')?`url(${v}) center/cover`:WPS[v]?.[1]||''):'';box.classList.toggle('walled',!!v);
}
window.openWall=()=>openSheet(head('Duvar kâğıdı','Sadece senin ekranında görünür.')+`<div class="wpgrid"><button onclick="setWall('')"><i></i><small>Varsayılan</small></button>${Object.entries(WPS).map(([k,[l,c]])=>`<button onclick="setWall('${k}')"><i style='background:${c.replace(/'/g,'&#39;')}'></i><small>${l}</small></button>`).join('')}</div><label class="btn block">${ic('image','sm')}Fotoğraf seç<input type="file" accept="image/*" class="fileinput" onchange="wallPhoto(this)"></label><label class="check"><input type="checkbox" id="wpAll"> Tüm sohbetlere uygula</label>`);
window.setWall=v=>{const w=wpData();w.r=w.r||{};if($('wpAll')?.checked){w.g=v;w.r={}}else w.r[activeRoom]=v;try{localStorage.setItem(mine('yg-wp'),JSON.stringify(w))}catch{toastErr('Fotoğraf cihaz için çok büyük.')}applyWall();closeSheet()};
window.wallPhoto=safe(async input=>{const f=input.files?.[0];if(!f)return;const bmp=await createImageBitmap(f),k=Math.min(1,900/Math.max(bmp.width,bmp.height)),c=newCanvas(bmp.width*k|0,bmp.height*k|0);c.getContext('2d').drawImage(bmp,0,0,c.width,c.height);setWall(c.toDataURL('image/jpeg',.72))});
const _openRoom=window.openRoom;
window.openRoom=async(...a)=>{await _openRoom(...a);applyWall()};

/* ---------- canlı konum (uçtan uca şifreli) ---------- */
let liveWatch=null;
window.openLive=safe(async()=>{
  if(!inChat()||!roomAesKey)return toastErr('Sohbeti aç.');
  const d=await q(sb.from('live_locations').select('*').eq('room_id',activeRoom).gt('until',new Date().toISOString()));
  const un=await unames(d.map(x=>x.user_id));
  const rows=await Promise.all(d.map(async x=>{const r=await decryptText(x,roomAesKey);let p=null;try{p=JSON.parse(r.text)}catch{}return {...x,p}}));
  openSheet(head('Canlı konum','Uygulama açıkken konumun güncellenir; yalnızca bu sohbettekiler görür.')+`<div class="list">${rows.filter(r=>r.p).map(r=>`<div class="ygcard row">${avatar(un[r.user_id]||'?',36)}<div class="grow"><b>@${esc(un[r.user_id]||'?')}</b><small>${timeAgo(r.updated_at)} · ${trDT(r.until)} saatine kadar</small></div><a class="btn sm primary" target="_blank" rel="noopener" href="https://www.google.com/maps?q=${+r.p.a},${+r.p.o}">Haritada</a></div>`).join('')||empty('pin','Şu an paylaşan yok')}</div>${liveWatch?.room===activeRoom?'<button class="btn danger block" onclick="liveStop()">Paylaşımımı durdur</button>':`<div class="acts three"><button class="btn" onclick="liveStart(15)">15 dk</button><button class="btn" onclick="liveStart(60)">1 saat</button><button class="btn" onclick="liveStart(480)">8 saat</button></div>`}`);
});
window.liveStart=safe(async mins=>{
  if(!navigator.geolocation)return toastErr('Bu cihaz konum vermiyor.');
  await liveStop(true);
  const room=activeRoom,key=roomAesKey,until=new Date(Date.now()+mins*6e4).toISOString();let last=0;
  const watch=navigator.geolocation.watchPosition(async pos=>{
    if(Date.now()>new Date(until))return liveStop(true);
    if(Date.now()-last<20000)return;last=Date.now();
    const enc=await encryptText(JSON.stringify({a:+pos.coords.latitude.toFixed(5),o:+pos.coords.longitude.toFixed(5)}),key);
    const {error}=await sb.from('live_locations').upsert({room_id:room,user_id:user.id,...enc,until,updated_at:new Date().toISOString()},{onConflict:'room_id,user_id'});
    if(error)toastErr(trErr(error.message));
  },()=>toastErr('Konum izni verilmedi.'),{enableHighAccuracy:true});
  liveWatch={room,watch};closeSheet();toast('Canlı konum paylaşılıyor');
});
async function liveStop(quiet){if(!liveWatch)return;const w=liveWatch;liveWatch=null;navigator.geolocation.clearWatch(w.watch);await sb.from('live_locations').delete().eq('room_id',w.room).eq('user_id',user.id);if(!quiet){closeSheet();toast('Konum paylaşımı durdu')}}
window.liveStop=()=>liveStop();

/* ---------- çıkartmalar ---------- */
const YS=['Hayırlı Cumalar','Eyvallah','Kolay gelsin','Afiyet olsun','Maşallah','Selamünaleyküm','Geçmiş olsun','Çay içelim mi?','Allah razı olsun'];
function starPath(x,cx,cy,R,r){x.beginPath();for(let k=0;k<16;k++){const rr=k%2?r:R,a=k*Math.PI/8;x.lineTo(cx+rr*Math.cos(a),cy+rr*Math.sin(a))}x.closePath()}
function wrapText(x,text,cx,cy,maxW,lh){const lines=[];let cur='';for(const w of String(text).split(/\s+/)){const t=cur?cur+' '+w:w;if(x.measureText(t).width>maxW&&cur){lines.push(cur);cur=w}else cur=t}if(cur)lines.push(cur);lines.forEach((l,i)=>x.fillText(l,cx,cy-(lines.length-1)*lh/2+i*lh))}
function yerliSticker(i){
  const c=newCanvas(512,512),x=c.getContext('2d'),COL=[['#0e7c86','#0b3b63'],['#b8311f','#5c1020'],['#1d4ed8','#0b1a3a'],['#168050','#064e3b']][i%4];
  const g=x.createLinearGradient(0,0,512,512);g.addColorStop(0,COL[0]);g.addColorStop(1,COL[1]);
  starPath(x,256,256,250,200);x.fillStyle=g;x.fill();x.lineWidth=14;x.strokeStyle='#f6d27a';x.stroke();
  x.fillStyle='#fff';x.textAlign='center';x.textBaseline='middle';x.font='800 58px "Plus Jakarta Sans",sans-serif';wrapText(x,YS[i],256,262,310,68);return c;
}
window.openStickers=safe(async()=>{
  const d=await q(sb.from('my_stickers').select('id,object_path').order('created_at',{ascending:false}).limit(40));
  const urls=await Promise.all(d.map(s=>signed(s.object_path)));
  openSheet(head('Çıkartmalar',inChat()?'Dokun, sohbete gitsin.':'Kendi çıkartmanı yap; sohbette ••• menüsünden gönder.')+`<label class="btn primary block">${ic('plus','sm')}Fotoğraftan çıkartma yap<input type="file" accept="image/*" class="fileinput" onchange="makeSticker(this)"></label>${d.length?`<div class="stgrid">${d.map((s,i)=>`<button data-p="${esc(s.object_path)}" onclick="sendMine(this.dataset.p)" oncontextmenu="delSticker('${s.id}');return false"><img src="${urls[i]}" alt="Çıkartma"></button>`).join('')}</div>`:''}<label class="label">Yerli çıkartmalar</label><div class="stgrid">${YS.map((t,i)=>`<button onclick="sendYs(${i})"><img src="${yerliSticker(i).toDataURL()}" alt="${t}"></button>`).join('')}</div>`,{tall:true});
});
async function sendSticker(blob){closeSheet();await sendMediaBlob(blob,{k:'image',mt:'image/png',stk:1,w:512,h:512});await loadMessages(true)}
window.sendYs=safe(async i=>{if(!inChat())return toastErr('Göndermek için bir sohbet aç.');await sendSticker(await toBlob(yerliSticker(i),'image/png'))});
window.sendMine=safe(async p=>{if(!inChat())return toastErr('Göndermek için bir sohbet aç.');await sendSticker(await (await fetch(await signed(p))).blob())});
window.makeSticker=safe(async input=>{
  const f=input.files?.[0];if(!f)return;const bmp=await createImageBitmap(f),c=newCanvas(512,512),x=c.getContext('2d'),s=Math.min(bmp.width,bmp.height);
  x.beginPath();x.arc(256,256,248,0,7);x.save();x.clip();x.drawImage(bmp,(bmp.width-s)/2,(bmp.height-s)/2,s,s,0,0,512,512);x.restore();x.lineWidth=16;x.strokeStyle='#fff';x.stroke();
  const b=await toBlob(c,'image/png'),path=`${user.id}/stk/${crypto.randomUUID()}.png`;
  await q(sb.storage.from(BUCKET).upload(path,b,{contentType:'image/png',cacheControl:'31536000'}));
  await q(sb.from('my_stickers').insert({user_id:user.id,object_path:path}));openStickers();
});
window.delSticker=safe(async id=>{if(!await askConfirm({title:'Çıkartma silinsin mi?',text:'Galerinden kaldırılır.',ok:'Sil',danger:true}))return;await q(sb.from('my_stickers').delete().eq('id',id));openStickers()});

/* ---------- sohbet menüsü ekleri ---------- */
const chatExtras=()=>`<div class="xgrid">${[['timer','Zamanla','openScheduled()'],['game','Oyun','chatGames()'],['cal','Etkinlik',`openEvents('${activeRoom}')`],['pin','Canlı konum','openLive()'],['sticker','Çıkartma','openStickers()'],['image','Duvar kâğıdı','openWall()']].map(([i,t,f])=>`<button onclick="${f}">${ic(i)}<small>${t}</small></button>`).join('')}</div>`;
const _chatMenu=window.chatMenu;
window.chatMenu=()=>{_chatMenu();$('sheetBody').querySelector('.menu')?.insertAdjacentHTML('beforebegin',chatExtras())};
const _attach=window.attachSheet;
window.attachSheet=()=>{_attach();if($('sheet').classList.contains('show'))$('sheetBody').insertAdjacentHTML('beforeend',chatExtras())};

/* ---------- stüdyo: yazı hikâyesi, kolaj, tebrik kartı ---------- */
const STY=[['#0b1a3a','#13306b','rgba(246,200,95,.2)','#f8dc8c'],['#04383a','#0e7c86','rgba(255,255,255,.14)','#ffffff'],['#4a0d14','#b8311f','rgba(255,214,150,.2)','#ffe2b0'],['#1a0f33','#6d28d9','rgba(255,255,255,.14)','#fde7ff'],['#052e16','#168050','rgba(255,255,255,.12)','#eaffd9']];
let cardStyle=0,curCanvas=null;
function cardCanvas(text,st,sub){
  const c=newCanvas(1080,1920),x=c.getContext('2d'),[a,b,l,fg]=STY[st];
  const g=x.createLinearGradient(0,0,1080,1920);g.addColorStop(0,a);g.addColorStop(1,b);x.fillStyle=g;x.fillRect(0,0,1080,1920);
  x.strokeStyle=l;x.lineWidth=3;for(let yy=0;yy<=2000;yy+=180)for(let xx=0;xx<=1100;xx+=180){starPath(x,xx,yy,70,36);x.stroke()}
  x.fillStyle='rgba(0,0,0,.32)';starPath(x,540,960,520,430);x.fill();x.lineWidth=6;x.strokeStyle=fg;x.stroke();
  x.fillStyle=fg;x.textAlign='center';x.textBaseline='middle';
  const size=text.length>60?62:text.length>28?78:96;x.font=`800 ${size}px "Plus Jakarta Sans",Inter,sans-serif`;wrapText(x,text,540,940,700,size*1.25);
  if(sub){x.font='500 40px Inter,sans-serif';x.fillText(sub,540,1210)}
  x.font='800 38px "Plus Jakarta Sans",sans-serif';x.globalAlpha=.85;x.fillText('YERLİGRAM',540,1800);x.globalAlpha=1;return c;
}
async function canvasFile(c){return new File([await toBlob(c,'image/jpeg',.9)],'yerligram.jpg',{type:'image/jpeg'})}
window.shareCanvas=safe(async type=>{
  if(!curCanvas)return toastErr('Önce bir şey oluştur.');const f=await canvasFile(curCanvas);closeSheet();openComposer(type);
  const dt=new DataTransfer();dt.items.add(f);$('mediaFile').files=dt.files;fileChosen();
});
window.saveCanvas=safe(async()=>{if(curCanvas)saveBlob(await toBlob(curCanvas),'yerligram-kart.jpg')});
const shareBtns=`<div class="acts three"><button class="btn primary" onclick="shareCanvas('story')">Hikâyeye</button><button class="btn" onclick="shareCanvas('post')">Gönderi</button><button class="btn" onclick="saveCanvas()">İndir</button></div>`;
function showCanvas(c){curCanvas=c;const el=$('cvPrev');if(!el)return;el.src=c.toDataURL('image/jpeg',.6);el.classList.remove('hidden')}
window.openStudio=()=>openSheet(head('Stüdyo','Hikâyen ve gönderin için hazır araçlar.')+`<div class="menu">${mitem('type','Yazı hikâyesi','Çini desenli zemin üstüne yazı','openTextStory()')}${mitem('grid','Kolaj','2–4 fotoğrafı birleştir','openCollage()')}${mitem('gift','Tebrik kartı','Cuma, bayram, kandil, doğum günü','openCards()')}${mitem('sticker','Çıkartma yap','Fotoğraftan sohbet çıkartması','openStickers()')}${mitem('music','Müzik kütüphanesi','Telifsiz parçalar','openMusicLib()')}</div>`);
window.openTextStory=()=>{curCanvas=null;openSheet(head('Yazı hikâyesi')+`<textarea class="input" id="tsText" rows="2" maxlength="140" placeholder="Ne yazalım?" oninput="drawText12()"></textarea><div class="swatches">${STY.map(([a,b],i)=>`<button style="background:linear-gradient(135deg,${a},${b})" onclick="pickStyle(${i})" aria-label="Zemin ${i+1}"></button>`).join('')}</div><img id="cvPrev" class="cvprev hidden" alt="Önizleme">${shareBtns}`,{tall:true})};
const drawText12=debounce(()=>{const t=$('tsText')?.value.trim();if(t)showCanvas(cardCanvas(t,cardStyle))},250);
window.drawText12=drawText12;
window.pickStyle=i=>{cardStyle=i;if($('tsText'))drawText12();else if($('cardPick'))cardDraw()};
const CARDS=['Hayırlı Cumalar','Bayramınız Mübarek Olsun','Kandiliniz Mübarek Olsun','Hayırlı Ramazanlar','Doğum Günün Kutlu Olsun','Geçmiş Olsun','Hayırlı Olsun','Başınız Sağ Olsun','Teşekkür Ederim'];
window.openCards=()=>{curCanvas=null;openSheet(head('Tebrik kartı')+`<select class="input" id="cardPick" onchange="cardDraw()">${CARDS.map(c=>`<option>${c}</option>`).join('')}</select><input class="input" id="cardFrom" maxlength="30" placeholder="İmza (isteğe bağlı)" oninput="cardDraw()"><div class="swatches">${STY.map(([a,b],i)=>`<button style="background:linear-gradient(135deg,${a},${b})" onclick="pickStyle(${i})" aria-label="Zemin ${i+1}"></button>`).join('')}</div><img id="cvPrev" class="cvprev hidden" alt="Önizleme">${shareBtns}`,{tall:true});cardDraw()};
window.cardDraw=debounce(()=>{if($('cardPick'))showCanvas(cardCanvas($('cardPick').value,cardStyle,$('cardFrom').value.trim()))},200);
window.openCollage=()=>{curCanvas=null;openSheet(head('Kolaj','2 ile 4 fotoğraf seç.')+`<label class="btn primary block">${ic('image','sm')}Fotoğrafları seç<input type="file" accept="image/*" multiple class="fileinput" onchange="makeCollage(this)"></label><img id="cvPrev" class="cvprev hidden" alt="Önizleme">${shareBtns}`,{tall:true})};
window.makeCollage=safe(async input=>{
  const fs=[...input.files].slice(0,4);if(fs.length<2)return toastErr('En az 2 fotoğraf seç.');
  const bm=await Promise.all(fs.map(f=>createImageBitmap(f))),c=newCanvas(1080,1350),x=c.getContext('2d'),G=14;
  x.fillStyle='#0b1a3a';x.fillRect(0,0,1080,1350);
  const W=1080-G*3,H=1350-G*3;
  const cells=bm.length===2?[[0,0,2,1],[0,1,2,1]]:bm.length===3?[[0,0,2,1],[0,1,1,1],[1,1,1,1]]:[[0,0,1,1],[1,0,1,1],[0,1,1,1],[1,1,1,1]];
  cells.forEach(([cx,cy,cw],i)=>{const b=bm[i],w=cw===2?1080-G*2:W/2,h=H/2,px=G+cx*(W/2+G),py=G+cy*(h+G),k=Math.max(w/b.width,h/b.height),sw=w/k,sh=h/k;x.drawImage(b,(b.width-sw)/2,(b.height-sh)/2,sw,sh,px,py,w,h)});
  showCanvas(c);
});

/* ---------- bildirim tercihleri ve herkese duyuru ---------- */
const NCATS=[['message','Mesajlar'],['like','Beğeniler'],['comment','Yorum ve bahsetmeler'],['follow','Takip'],['call','Aramalar'],['event','Etkinlikler'],['announce','Duyurular'],['other','Diğer']];
const hhmm=m=>m==null?'':String(m/60|0).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
window.openNotifyPrefs=safe(async()=>{
  const {data}=await sb.from('notify_prefs').select('*').eq('user_id',user.id).maybeSingle(),p=data||{off:[]};
  openSheet(head('Hangi bildirimler gelsin?','Telefona gelen bildirimler için.')+`<div class="set-group">${NCATS.map(([k,l])=>`<label class="set-row"><b>${l}</b><input type="checkbox" class="tgl" id="nc-${k}" ${p.off?.includes(k)?'':'checked'}></label>`).join('')}</div><label class="label">Sessiz saatler (bildirim sessiz gelir)</label><div class="two"><input class="input" type="time" id="qFrom" value="${hhmm(p.quiet_from)}"><input class="input" type="time" id="qTo" value="${hhmm(p.quiet_to)}"></div><label class="check"><input type="checkbox" id="qPray" ${p.pray_quiet?'checked':''}> Namaz vakitlerinde 20 dakika sessiz</label><button class="btn primary block" onclick="saveNotifyPrefs()">Kaydet</button>`,{tall:true});
});
window.saveNotifyPrefs=safe(async()=>{
  const off=NCATS.filter(([k])=>!$('nc-'+k).checked).map(([k])=>k),mm=v=>v?(+v.slice(0,2))*60+(+v.slice(3,5)):null,pl=getPlace()||ILLER.find(i=>i.n==='Ordu');
  await q(sb.from('notify_prefs').upsert({user_id:user.id,off,quiet_from:mm($('qFrom').value),quiet_to:mm($('qTo').value),pray_quiet:$('qPray').checked,lat:pl?Math.round(pl.a*10)/10:null,lon:pl?Math.round(pl.o*10)/10:null},{onConflict:'user_id'}));
  closeSheet();toast('Tercihlerin kaydedildi');
});
const _admSite=admSite;
admSite=(...a)=>{const r=_admSite(...a);if(ME.owner&&$('admBody'))$('admBody').insertAdjacentHTML('beforeend',`<div class="adm-card"><div class="top"><b>📢 Herkese bildirim gönder</b></div><textarea class="input" id="bcastText" maxlength="200" rows="2" placeholder="Duyuru metni"></textarea><div class="acts"><button class="btn primary" onclick="adminBroadcast()">Gönder</button></div><p class="small">Herkesin telefonuna gider ve duyuru şeridinde görünür. 10 dakikada bir gönderebilirsin.</p></div>`);return r};
window.adminBroadcast=safe(async()=>{const t=$('bcastText').value.trim();if(t.length<3)return toastErr('En az 3 harf.');if(!await askConfirm({title:'Herkese gönderilsin mi?',text:t,ok:'Gönder'}))return;const n=await q(sb.rpc('yg_admin_broadcast',{p_text:t}));toast(n+' kişiye gönderildi')});

/* ---------- istatistik, rozet, anılar, hareketler, yıl özeti ---------- */
async function countIn(t,col,vals){if(!vals.length)return 0;const {count}=await sb.from(t).select('*',{count:'exact',head:true}).in(col,vals);return count||0}
async function countEq(t,col,v){const {count}=await sb.from(t).select('*',{count:'exact',head:true}).eq(col,v);return count||0}
async function myStats(){
  const posts=await q(sb.from('posts').select('id,caption,created_at,post_type').eq('user_id',user.id).order('created_at',{ascending:false}).limit(300));
  const ids=posts.map(p=>p.id);
  const [likes,comments,followers,following,msgs,stories,board,channels]=await Promise.all([countIn('post_likes','post_id',ids.slice(0,200)),countIn('post_comments','post_id',ids.slice(0,200)),countEq('follows','following_id',user.id),countEq('follows','follower_id',user.id),countEq('chat_messages','sender_id',user.id),countEq('stories','user_id',user.id),countEq('yg_board','user_id',user.id),countEq('yg_channels','owner_id',user.id)]);
  return {posts:ids.length,reels:posts.filter(p=>p.post_type==='reel').length,likes,comments,followers,following,msgs,stories,board,channels,list:posts,days:streak?.days||1,best:streak?.best||1};
}
const stat=(n,l)=>`<div class="st"><b>${n}</b><small>${l}</small></div>`;
window.openStats=safe(async()=>{
  const s=await myStats();let top='';
  if(s.list.length){const {data}=await sb.from('post_likes').select('post_id').in('post_id',s.list.slice(0,100).map(p=>p.id)).limit(3000);const c={};(data||[]).forEach(r=>c[r.post_id]=(c[r.post_id]||0)+1);const best=Object.entries(c).sort((a,b)=>b[1]-a[1])[0];if(best){const p=s.list.find(x=>x.id===best[0]);top=`<button class="ygcard chrow" onclick="closeSheet();openPostById('${best[0]}')"><span class="big">🏆</span><div class="grow"><b>En sevilen gönderin</b><small>${best[1]} beğeni · ${esc((p?.caption||'').slice(0,50))}</small></div></button>`}}
  openSheet(head('İstatistiklerim')+`<div class="stats">${stat(s.posts,'Gönderi')}${stat(s.reels,'Klip')}${stat(s.likes,'Beğeni')}${stat(s.comments,'Yorum')}${stat(s.followers,'Takipçi')}${stat(s.following,'Takip')}${stat(s.msgs,'Mesaj')}${stat(s.stories,'Hikâye')}</div>${top}`,{tall:true});
});
const BADGES=[['🌱','İlk adım','İlk gönderini paylaş',s=>s.posts,1],['📸','Paylaşımcı','10 gönderi',s=>s.posts,10],['❤️','Sevilen','50 beğeni al',s=>s.likes,50],['💬','Sohbetçi','100 mesaj',s=>s.msgs,100],['🎞️','Klipçi','5 klip',s=>s.reels,5],['🤝','Çevre','10 takipçi',s=>s.followers,10],['🔥','Ateş','7 gün üst üste gel',s=>s.best,7],['🏅','Usta','30 günlük seri',s=>s.best,30],['📣','Yayıncı','Kanal aç',s=>s.channels,1],['🏘️','Mahalleli','Mahallede paylaş',s=>s.board,1]];
window.openBadges=safe(async()=>{
  const s=await myStats(),got=BADGES.filter(b=>b[3](s)>=b[4]).length;
  openSheet(head('Seri ve rozetler',`${s.days} gündür üst üste buradasın · en uzun seri ${s.best} gün · ${got}/${BADGES.length} rozet`)+`<div class="badges">${BADGES.map(([e,t,d,f,n])=>{const v=f(s),ok=v>=n;return `<div class="badge ${ok?'got':''}"><span>${e}</span><b>${t}</b><small>${d}</small><i style="--p:${Math.min(100,v/n*100)}%"></i></div>`}).join('')}</div>`,{tall:true});
});
window.openMemories=safe(async()=>{
  const d=await q(sb.from('posts').select(POST_SEL).eq('user_id',user.id).order('created_at',{ascending:false}).limit(300));
  const now=new Date(),mem=d.filter(p=>{const t=new Date(p.created_at);return t.getDate()===now.getDate()&&(now-t)>25*864e5});
  await signedBatch(mem);mem.forEach(p=>postStore.set(p.id,p));
  openSheet(head('Anılar','Ayın bugünkü gününde paylaştıkların.')+(mem.length?`<div class="list">${mem.map(p=>`<button class="ygcard chrow" onclick="closeSheet();openPostById('${p.id}')">${urlOf(p)&&p.media_assets[0].media_type==='image'?`<img class="thumb" src="${urlOf(p)}" alt="">`:'<span class="big">📝</span>'}<div class="grow"><b>${new Date(p.created_at).toLocaleDateString('tr-TR',{day:'numeric',month:'long',year:'numeric'})}</b><small>${esc((p.caption||'').slice(0,60))}</small></div></button>`).join('')}</div>`:empty('star','Bugün için anı yok','Paylaştıkça burası dolacak.')),{tall:true});
});
window.openActivity=safe(async()=>{
  const [lk,cm]=await Promise.all([q(sb.from('post_likes').select('post_id').eq('user_id',user.id).limit(40)),q(sb.from('post_comments').select('post_id,body,created_at').eq('user_id',user.id).order('created_at',{ascending:false}).limit(30))]);
  const ids=[...new Set([...lk,...cm].map(x=>x.post_id))];
  const ps=ids.length?await q(sb.from('posts').select('id,caption,author:profiles!posts_user_id_fkey(username)').in('id',ids)):[];
  const by=Object.fromEntries(ps.map(p=>[p.id,p]));
  const row=(e,id,sub)=>by[id]?`<button class="ygcard chrow" onclick="closeSheet();openPostById('${id}')"><span class="big">${e}</span><div class="grow"><b>@${esc(by[id].author?.username||'?')}</b><small>${esc(sub)}</small></div></button>`:'';
  openSheet(head('Hareketlerim')+`<label class="label">Yorumların</label><div class="list">${cm.map(c=>row('💬',c.post_id,c.body.slice(0,70))).join('')||'<p class="muted">Henüz yorum yok.</p>'}</div><label class="label">Beğendiklerin</label><div class="list">${lk.map(l=>row('❤️',l.post_id,(by[l.post_id]?.caption||'Gönderi').slice(0,70))).join('')||'<p class="muted">Henüz beğeni yok.</p>'}</div>`,{tall:true});
});
window.openYear=safe(async()=>{
  const s=await myStats(),y=new Date().getFullYear(),c=cardCanvas(`${y} özetim`,0),x=c.getContext('2d');
  x.clearRect(0,0,1080,1920);const g=x.createLinearGradient(0,0,0,1920);g.addColorStop(0,'#0b1a3a');g.addColorStop(1,'#13306b');x.fillStyle=g;x.fillRect(0,0,1080,1920);
  x.strokeStyle='rgba(246,200,95,.18)';x.lineWidth=3;for(let yy=0;yy<=2000;yy+=180)for(let xx=0;xx<=1100;xx+=180){starPath(x,xx,yy,70,36);x.stroke()}
  x.textAlign='center';x.textBaseline='middle';x.fillStyle='#f8dc8c';x.font='800 120px "Plus Jakarta Sans",sans-serif';x.fillText(`${y}`,540,230);x.font='600 54px Inter,sans-serif';x.fillStyle='#fff';x.fillText('@'+profile.username,540,350);
  [[s.posts,'gönderi'],[s.likes,'beğeni'],[s.msgs,'mesaj'],[s.followers,'takipçi'],[s.best,'günlük en uzun seri']].forEach(([n,l],i)=>{const yy=520+i*240;x.fillStyle='rgba(255,255,255,.08)';x.beginPath();x.roundRect?x.roundRect(140,yy,800,200,40):x.rect(140,yy,800,200);x.fill();x.fillStyle='#f8dc8c';x.font='800 92px "Plus Jakarta Sans",sans-serif';x.fillText(String(n),540,yy+78);x.fillStyle='#cdd3e6';x.font='500 36px Inter,sans-serif';x.fillText(l,540,yy+158)});
  x.fillStyle='#fff';x.font='800 40px "Plus Jakarta Sans",sans-serif';x.fillText('YERLİGRAM',540,1820);
  curCanvas=c;openSheet(head(`${y} özetim`)+`<img class="cvprev" src="${c.toDataURL('image/jpeg',.6)}" alt="Yıl özeti">${shareBtns}`,{tall:true});
});

/* ---------- kullanım süresi ---------- */
const today=()=>new Date().toLocaleDateString('sv-SE');
setInterval(()=>{
  if(document.visibilityState!=='visible'||!user)return;
  const u=LS.get('yg-use',{}),d=today();u[d]=(+u[d]||0)+15;Object.keys(u).sort().slice(0,-30).forEach(k=>delete u[k]);LS.set('yg-use',u);
  const lim=+LS.get('yg-limit',0);
  if(lim&&u[d]>=lim*60&&LS.get('yg-limit-warned','')!==d){LS.set('yg-limit-warned',d);openSheet(head('Mola zamanı ☕',`Bugün ${lim} dakikayı geçtin. Biraz ara vermek iyi gelir.`)+'<button class="btn primary block" onclick="closeSheet()">Tamam</button>')}
},15000);
window.openUsage=()=>{
  const u=LS.get('yg-use',{}),days=[...Array(7)].map((_,i)=>{const d=new Date(Date.now()-(6-i)*864e5);return [d.toLocaleDateString('tr-TR',{weekday:'short'}),Math.round((+u[d.toLocaleDateString('sv-SE')]||0)/60)]}),max=Math.max(1,...days.map(d=>d[1])),lim=+LS.get('yg-limit',0);
  openSheet(head('Kullanım süresi',`Bugün ${days[6][1]} dakika.`)+`<div class="bars">${days.map(([l,m])=>`<div><i style="height:${Math.max(3,m/max*100)}%"></i><b>${m}</b><small>${l}</small></div>`).join('')}</div><label class="label">Günlük hatırlatma</label><select class="input" onchange="setLimit(this.value)">${[0,15,30,60,90,120].map(v=>`<option value="${v}" ${lim===v?'selected':''}>${v?v+' dakika':'Kapalı'}</option>`).join('')}</select>`);
};
window.setLimit=v=>{LS.set('yg-limit',+v);LS.del('yg-limit-warned');toast(+v?'Hatırlatma kuruldu':'Hatırlatma kapalı')};

/* ---------- gizli kelimeler, veri indirme, tasarruf ---------- */
function ygHidden(t){const w=LS.get('yg-words',[]);if(!w.length||!t)return false;const l=String(t).toLocaleLowerCase('tr');return w.some(x=>l.includes(x))}
function ygMask(rows){rows.forEach(r=>{if(r.sender_id!==user.id&&r.text&&ygHidden(r.text))r.text='🙈 Gizli kelime içeren mesaj'})}
window.openHidden=()=>openSheet(head('Gizli kelimeler','Bu kelimeleri içeren yorum ve mesajlar senin ekranında gizlenir.')+`<textarea class="input" id="hwText" rows="3" placeholder="virgülle ayır">${esc(LS.get('yg-words',[]).join(', '))}</textarea><button class="btn primary block" onclick="saveHidden()">Kaydet</button>`);
window.saveHidden=()=>{LS.set('yg-words',$('hwText').value.split(',').map(s=>s.trim().toLocaleLowerCase('tr')).filter(s=>s.length>1).slice(0,100));closeSheet();toast('Kaydedildi')};
window.downloadMyData=safe(async()=>{
  const [p,c,b]=await Promise.all([q(sb.from('posts').select('caption,visibility,post_type,created_at').eq('user_id',user.id)),q(sb.from('post_comments').select('body,created_at').eq('user_id',user.id)),q(sb.from('yg_board').select('kind,district,body,created_at').eq('user_id',user.id))]);
  saveBlob(new Blob([JSON.stringify({profil:profile,gonderiler:p,yorumlar:c,mahalle:b},null,2)],{type:'application/json'}),'yerligram-verilerim.json');
});
window.toggleSaver=()=>{const v=!LS.get('yg-saver',false);LS.set('yg-saver',v);$('savSw')?.classList.toggle('on',v);toast(v?'Videolar dokununca yüklenecek':'Veri tasarrufu kapalı')};
const _openSettings=window.openSettings;
window.openSettings=async()=>{
  await _openSettings();
  const row=(i,c,l,f,x='')=>`<button class="set-row" onclick="${f}"><span class="sico" style="background:${c}">${ic(i,'sm')}</span><b>${l}</b>${x||'<span class="chev">›</span>'}</button>`;
  $('sheetBody').querySelector('.sheet-title')?.insertAdjacentHTML('afterend',`<div class="set-group">${row('grid','#0e7c86','Meydan — tüm özellikler',"closeSheet();go('hub')")}${row('bell','#ff9500','Hangi bildirimler gelsin','openNotifyPrefs()')}${row('lock','#5856d6',hasPw()?'Şifreyi değiştir':'Şifre belirle','passSheet()')}${row('eye','#64748b','Veri tasarrufu','toggleSaver()',`<span class="switch ${LS.get('yg-saver',false)?'on':''}" id="savSw"></span>`)}${row('dl','#168050','Verilerimi indir','downloadMyData()')}</div>`);
};
const _openTheme=window.openTheme;
window.openTheme=()=>{
  _openTheme();const t=getTheme(),skin=t.skin||'cini';
  $('sheetBody').querySelector('.sheet-title')?.insertAdjacentHTML('afterend',`<label class="label">Tasarım</label><div class="skins">${[['cini','Çini','linear-gradient(135deg,#0b1a3a,#13306b)','#f6c85f'],['neon','Neon cam','linear-gradient(135deg,#0a0a14,#1b1035)','#22d3ee'],['sade','Sade','linear-gradient(135deg,#ffffff,#eef1f6)','#e30a17']].map(([k,l,b,a])=>`<button class="${skin===k?'on':''}" onclick="setTheme({skin:'${k}'})"><i style="background:${b}"><u style="background:${a}"></u></i>${l}</button>`).join('')}</div>`);
};

/* ---------- profil: etiketlendiklerim ---------- */
const _renderProfTab=renderProfTab;
renderProfTab=async(...a)=>{
  if(profTab!=='tagged')return _renderProfTab(...a);
  const el=$('myPosts');el.innerHTML='<div class="skel" style="height:90px"></div>';$('folderChips').innerHTML='';
  const {data}=await sb.from('posts').select(POST_SEL).ilike('caption',`%@${profile.username}%`).neq('user_id',user.id).order('created_at',{ascending:false}).limit(30);
  await signedBatch(data||[]);(data||[]).forEach(p=>postStore.set(p.id,p));
  el.innerHTML=(data||[]).map(p=>tileHtml(p)).join('')||empty('at','Henüz etiket yok','Biri seni @'+esc(profile.username)+' diye anınca burada görünür.');
};

/* ---------- bildirime tıklama / bildirimden cevap ---------- */
const _handleNav=handleNav;
handleNav=href=>{
  if(!user){pendingNav=href;return}
  let u;try{u=new URL(href,location.href)}catch{return}
  const act=u.searchParams.get('act'),room=u.searchParams.get('room'),reply=u.searchParams.get('reply'),from=u.searchParams.get('from');
  if(act==='accept'&&from){history.replaceState(null,'',u.pathname);go('notifications');askConfirm({title:'Takip isteği',text:'Bu takip isteği onaylansın mı?',ok:'Onayla'}).then(ok=>{if(ok)answerFollow(from,true)});return}
  _handleNav(href);
  if(room&&act==='mute')setTimeout(()=>{if(activeRoom===room&&!mutedRooms.has(room))toggleMute()},1200);
  if(room&&reply)setTimeout(()=>{if(activeRoom===room){$('messageInput').value=reply.slice(0,1000);syncComposer()}},1200);
};
navigator.serviceWorker?.addEventListener('message',safe(async e=>{
  const d=e.data;if(d?.type!=='reply'||!d.room||!d.text||!user)return;
  await openRoom(d.room,null,'Sohbet');
  if(activeRoom===d.room&&roomAesKey){await sendText(String(d.text).slice(0,1000));toast('Cevabın gönderildi')}
}));

/* ---------- başlat ---------- */
let v12On=false;
async function v12Start(){
  NK.announce=['megaphone','herkese bir duyuru gönderdi','#e30a17'];
  renderHome();
  new MutationObserver(debounce(()=>decorateFeed().catch(()=>{}),60)).observe($('posts'),{childList:true});
  new MutationObserver(debounce(()=>decorateReels().catch(()=>{}),60)).observe($('reelList'),{childList:true});
  decorateFeed().catch(()=>{});decorateReels().catch(()=>{});
  try{const {data}=await sb.rpc('yg_streak_ping');streak=data;if(data&&$('streakDays'))$('streakDays').textContent=data.days}catch{}
}
const _boot=boot;
boot=async u=>{await _boot(u);if(!v12On&&bootDone){v12On=true;v12Start()}};
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&bootDone)adminInbox()});
window.addEventListener('pagehide',()=>{if(vr)leaveRoom()});
