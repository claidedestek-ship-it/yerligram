/* YERLİGRAM açılış ekranı */
(()=>{
try{if(sessionStorage.getItem('yg-splash'))return;sessionStorage.setItem('yg-splash','1')}catch(e){}
const d=document.createElement('div');d.id='ygSplash';d.setAttribute('aria-hidden','true');
d.innerHTML=`<style>
#ygSplash{position:fixed;inset:0;z-index:2147483647;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:22px;background:radial-gradient(circle at 50% 40%,#1b3575 0,#0a1233 45%,#04071a 100%);font-family:system-ui,-apple-system,Roboto,sans-serif;transition:opacity .5s,transform .5s;overflow:hidden}
#ygSplash.go{opacity:0;transform:scale(1.08);pointer-events:none}
#ygSplash svg{width:min(48vw,210px);filter:drop-shadow(0 0 26px #39c8ff88)}
#ygSplash .s{stroke-dasharray:1;stroke-dashoffset:1;animation:ygd 1.1s .1s ease forwards}
#ygSplash .t{transform-origin:256px 318px;animation:ygb .8s .7s cubic-bezier(.2,1.5,.4,1) both}
#ygSplash .g{animation:ygf .6s 1s both}
#ygSplash b{font-family:'Yg Logo',system-ui;font-weight:400;font-size:46px;line-height:1.6;padding:0 14px;background:linear-gradient(90deg,#ffe3a0,#d79a2b,#fff0c4,#d79a2b);background-size:300% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;animation:ygu .7s 1s both,ygs 2.4s 1s linear infinite}
#ygSplash small{color:#9fc4ff;letter-spacing:5px;font-size:12px;animation:ygf .6s 1.4s both}
@keyframes ygd{to{stroke-dashoffset:0}}@keyframes ygb{from{transform:scale(0);opacity:0}}
@keyframes ygf{from{opacity:0}}@keyframes ygu{from{opacity:0;transform:translateY(16px)}}@keyframes ygs{to{background-position:-300% 0}}
@media(prefers-reduced-motion:reduce){#ygSplash *{animation:none!important;stroke-dashoffset:0!important}}
</style><svg viewBox="40 40 432 432"><defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#14285c"/><stop offset="1" stop-color="#060b1f"/></linearGradient><linearGradient id="au" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe3a0"/><stop offset="1" stop-color="#d79a2b"/></linearGradient><linearGradient id="tq" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4ef2e0"/><stop offset="1" stop-color="#3a8dff"/></linearGradient></defs><polygon class="s" pathLength="1" points="423.3,284.7 394.6,313.4 394.6,394.6 313.4,394.6 256.0,452.0 198.6,394.6 117.4,394.6 117.4,313.4 60.0,256.0 117.4,198.6 117.4,117.4 198.6,117.4 256.0,60.0 313.4,117.4 394.6,117.4 394.6,198.6 452.0,256.0" fill="none" stroke="url(#tq)" stroke-width="16" stroke-linejoin="round"/><path class="t" d="M256 150 C280 178 296 196 298 214 C316 196 336 188 352 190 C360 262 326 316 256 318 C186 316 152 262 160 190 C176 188 196 196 214 214 C216 196 232 178 256 150 Z" fill="url(#au)"/><path class="g" d="M256 318 L256 372 M256 366 C232 366 212 352 204 334 M256 366 C280 366 300 352 308 334" fill="none" stroke="url(#au)" stroke-width="18" stroke-linecap="round"/></svg><b>Yerligram</b><small>BİZDEN, BİZE</small>`;
document.documentElement.appendChild(d);
const end=()=>{d.classList.add('go');setTimeout(()=>d.remove(),550)};
d.addEventListener('click',end);setTimeout(end,2600);
})();
