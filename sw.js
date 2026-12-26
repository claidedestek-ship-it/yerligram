const CACHE='yerligram-shell-v12';
const CORE=['./','./index.html','./style.css','./theme.css','./app.js','./splash.js','./manifest.webmanifest','./icons/icon.svg','./icons/cini.svg','./icons/icon-192.png',
  './fonts/sans-latin.woff2','./fonts/sans-ext.woff2','./fonts/display-latin.woff2','./fonts/display-ext.woff2','./fonts/logo-latin.woff2','./fonts/logo-ext.woff2'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(CORE)).then(()=>self.skipWaiting())));
// Şifreli sohbet medyası önbelleği (yg-dm-v1) korunur
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE&&k!=='yg-dm-v1').map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
// Ağ öncelikli: yeni sürüm hemen gelir, çevrimdışıyken önbellekten açılır.
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=='GET'||u.origin!==location.origin)return;
  e.respondWith(fetch(e.request).then(res=>{if(res.ok){const copy=res.clone();caches.open(CACHE).then(c=>c.put(e.request,copy))}return res}).catch(()=>caches.match(e.request)));
});

// ---- Web Push: uygulama kapalıyken de bildirim ----
self.addEventListener('push',e=>{
  let d={};
  try{d=e.data?e.data.json():{}}catch{d={body:e.data?e.data.text():''}}
  const icon=new URL(d.icon||'icons/icon-192.png',self.registration.scope).href;
  const badge=new URL(d.badge||'icons/badge-72.png',self.registration.scope).href;
  let actions=Array.isArray(d.actions)?d.actions.slice():[];
  // Mesaj bildiriminde yazarak cevap (Android destekler; desteklemeyen düğme olarak gösterir)
  if(String(d.tag||'').startsWith('message-')){
    actions=[{action:'reply',type:'text',title:'Cevapla',placeholder:'Mesaj yaz…',url:d.data?.url},...actions.filter(a=>a.action==='mute')];
  }
  const opts={body:d.body||'Yeni bir bildirimin var.',icon,badge,data:{...(d.data||{}),actions},
    tag:d.tag||d.data?.notificationId||undefined,renotify:!!d.tag&&!d.silent,silent:!!d.silent,requireInteraction:!!d.sticky,
    actions:actions.map(a=>({action:a.action,title:a.title,...(a.type?{type:a.type,placeholder:a.placeholder}:{})}))};
  if(!d.silent)opts.vibrate=d.sticky?[300,150,300,150,300]:[80,40,80];
  e.waitUntil(Promise.all([
    self.registration.showNotification(d.title||'YERLİGRAM',opts),
    d.count&&self.navigator.setAppBadge?self.navigator.setAppBadge(d.count).catch(()=>{}):null
  ]));
});
self.addEventListener('notificationclick',e=>{
  const n=e.notification,data=n.data||{};n.close();
  if(e.action==='dismiss')return;
  const scope=self.registration.scope;
  const act=(data.actions||[]).find(a=>a.action===e.action);
  let url=new URL(act?.url||data.url||'./',scope);
  let msg={type:'nav',url:url.href};
  if(e.action==='reply'){
    const room=url.searchParams.get('room'),text=(e.reply||'').trim();
    if(room&&text){msg={type:'reply',room,text};url.searchParams.set('reply',text)}
  }
  e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(list=>{
    for(const c of list){if('focus' in c){c.postMessage(msg);return c.focus()}}
    return self.clients.openWindow(url.href);
  }));
});
