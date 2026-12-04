/* EvoSync follower: EvoLyric ikut EvoBeat (host). Dua jalur masuk:
   1) link/QR evolyric.com/?join=KODE dari EvoBeat;
   2) band: akun penguji yang jadi anggota band otomatis tersambung saat MD memulai sesi band (tanpa scan).
   Akun non-penguji tidak melakukan apa-apa (satu cek sync_is_tester setelah login). Setelah ikut:
   - lagu yang sama dibuka otomatis (dicocokkan lewat judul, lalu artis);
   - auto-scroll dan jeda Intro/Interlude EvoLyric dimatikan: posisi mengikuti host;
   - section yang sedang dimainkan EvoBeat di-highlight dan pindah tepat saat bar pertamanya terdengar,
     dihitung dari jadwal section host (jam server EvoSync), jadi tidak ikut delay internet.
   Memakai global EvoLyric: sb, songs, cur, openSong, jump, setPlay, secEls, playing, waiting, note, ID. */
(()=>{
const TIME_URL='https://evosync.evolution-official-id.workers.dev/api/time';
const KEY='evosync.join';
try{Object.assign(ID,{
 'Following EvoBeat':'Ikut EvoBeat','Waiting for the host':'Menunggu host','Count-in':'Hitungan awal','Leave':'Keluar',
 'Sign in to follow EvoBeat':'Masuk dulu untuk ikut EvoBeat','Joined the EvoBeat session':'Ikut sesi EvoBeat',
 'You left the EvoBeat session':'Kamu keluar dari sesi EvoBeat','Joined the band session':'Tersambung ke sesi band','This song is not in your library':'Lagu ini belum ada di library kamu',
 'bar':'bar'})}catch(e){}

const u=new URL(location.href),code=u.searchParams.get('join');
if(code){try{sessionStorage.setItem(KEY,code)}catch(e){}u.searchParams.delete('join');history.replaceState(history.state,'',u.pathname+(u.search||'')+u.hash)}
let pending=null;try{pending=sessionStorage.getItem(KEY)}catch(e){}
const bandMode=!pending; // tanpa kode join: hanya pantau band (khusus akun penguji); selain itu EvoLyric berjalan seperti biasa

let sync=null,pill=null,lastEl=null,songKey='',missKey='',raf=0,lastLab=null;
const norm=x=>String(x||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^a-z0-9 ]+/g,' ').replace(/\s+/g,' ').trim();
const base=x=>norm(x).replace(/\s*\d+$/,'').trim();

async function boot(){
 for(let i=0;i<120;i++){ // tunggu klien Supabase EvoLyric siap (maks ±60 dtk)
  if(typeof sb!=='undefined'&&sb&&sb.auth&&typeof sb.auth.getSession==='function'){const s=(await sb.auth.getSession()).data.session;if(s)return bandMode?watch():join();if(i===8&&!bandMode)note('Sign in to follow EvoBeat',1)}
  await new Promise(r=>setTimeout(r,500))}}
async function watch(){
 try{
  sync=new EvoSync(sb,{app:'evolyric',timeUrl:TIME_URL});
  if(!await sync.isTester()){sync=null;return}
  await sync.syncClock();sync.startClockLoop();
  sync.watchBands({onJoin:()=>{sync.addEventListener('state',onState);lastEl=null;songKey='';missKey='';
   makePill();onState();note('Joined the band session');cancelAnimationFrame(raf);raf=requestAnimationFrame(loop)}});
 }catch(e){sync=null}}
async function join(){
 try{
  sync=new EvoSync(sb,{app:'evolyric',timeUrl:TIME_URL});
  await sync.syncClock();sync.startClockLoop();
  await sync.join(pending);
  try{sessionStorage.removeItem(KEY)}catch(e){}
  sync.addEventListener('state',onState);
  makePill();onState();note('Joined the EvoBeat session');
  cancelAnimationFrame(raf);raf=requestAnimationFrame(loop);
 }catch(e){try{sessionStorage.removeItem(KEY)}catch(x){}note(String(e.message||e),1)}}

function onState(){
 const st=sync.state,sg=st.song;if(!sg||!sg.title)return;
 const k=norm(sg.title)+'|'+norm(sg.artist);if(k===songKey)return;
 const T=norm(sg.title),A=norm(sg.artist);
 const hits=songs.filter(s=>norm(s.title)===T);
 const s=hits.find(s=>A&&norm(s.artist)===A)||hits[0];
 if(!s){if(missKey!==k){missKey=k;note('This song is not in your library',1);setPill(sg.title,'')}return}
 songKey=k;lastEl=null;openSong(s);
}

// section lirik untuk section host ke-si: nama persis dulu, lalu nama dasar (Verse 2 → verse) + urutan kemunculan
function mapSec(si,name){
 const els=secEls(),secs=sync.state.secs||[],full=norm(name),b=base(name);
 const occ=(list,f,upto)=>{let n=-1;for(let i=0;i<=upto&&i<list.length;i++)if(f(list[i]))n++;return Math.max(0,n)};
 const ex=els.filter(d=>norm(d.dataset.k)===full);
 if(ex.length)return ex[Math.min(ex.length-1,occ(secs,x=>norm(x)===full,si))];
 const bs=els.filter(d=>base(d.dataset.k)===b);
 if(bs.length)return bs[Math.min(bs.length-1,occ(secs,x=>base(x)===b,si))];
 return null}

function mark(el){
 const t=$('#txt');if(!t)return;t.classList.add('evs-follow');
 t.querySelectorAll('.evs-act').forEach(x=>x.classList.remove('evs-act'));
 if(!el)return;let n=el;do{n.classList.add('evs-act');n=n.nextElementSibling}while(n&&!n.classList.contains('sec')&&!n.classList.contains('end'))}

function loop(){
 raf=requestAnimationFrame(loop);
 if(!sync||!sync.session)return;
 const st=sync.state;
 if(typeof playing!=='undefined'&&playing)setPlay(false); // mode band: tidak ada auto-scroll sendiri
 waiting=false;
 if(!st.playing||!st.segs||!st.segs.length){setPill('','Waiting for the host');return}
 if(songKey==='')return;
 const now=sync.serverNow(),sg=st.segs;let k=-1;for(let i=0;i<sg.length;i++)if(sg[i].at<=now)k=i;
 const s=sg[Math.max(0,k)],el=mapSec(s.si,s.name);
 if(k<0){setPill(s.name,'Count-in');if(el&&el!==lastEl){lastEl=el;jump(el);mark(null)}return}
 const bar=Math.min(s.bars,s.b0+Math.floor((now-s.at)/s.barMs)+1);
 setPill(s.name,'bar',bar+'/'+s.bars);
 if(el!==lastEl){lastEl=el;if(el)jump(el);mark(el)}}

function makePill(){
 pill=document.createElement('div');pill.id='evs-pill';
 pill.innerHTML='<span class="evs-dot"></span><span class="evs-l">Following EvoBeat</span><b class="evs-s" data-nt></b><span class="evs-b"></span><span class="evs-n" data-nt></span><button type="button" class="evs-x">Leave</button>';
 pill.querySelector('.evs-x').onclick=leave;document.body.append(pill)}
function setPill(name,label,num){if(!pill)return;pill.querySelector('.evs-s').textContent=name||'';
 if(lastLab!==(label||'')){lastLab=label||'';pill.querySelector('.evs-b').textContent=lastLab}pill.querySelector('.evs-n').textContent=num||''}
async function leave(){cancelAnimationFrame(raf);try{sync.unwatchBands&&sync.unwatchBands();await sync.leave()}catch(e){}sync=null;pill&&pill.remove();pill=null;
 const t=$('#txt');if(t){t.classList.remove('evs-follow');t.querySelectorAll('.evs-act').forEach(x=>x.classList.remove('evs-act'))}
 note('You left the EvoBeat session')}

const css=document.createElement('style');css.textContent=
 '#evs-pill{position:fixed;left:50%;transform:translateX(-50%);top:calc(env(safe-area-inset-top) + 6px);z-index:9000;display:flex;align-items:center;gap:6px;'+
 'background:rgba(16,20,30,.92);color:#eef2fa;border:1px solid rgba(255,255,255,.14);border-radius:999px;padding:5px 6px 5px 12px;font:600 13px/1.2 system-ui,sans-serif;'+
 'max-width:calc(100vw - 16px);white-space:nowrap;box-shadow:0 6px 20px rgba(0,0,0,.4)}'+
 '#evs-pill .evs-dot{width:8px;height:8px;border-radius:50%;background:#2ee59d;flex:none}'+
 '#evs-pill .evs-l{opacity:.7}#evs-pill .evs-s{color:#33c4ff;overflow:hidden;text-overflow:ellipsis}#evs-pill .evs-b{opacity:.7}'+
 '#evs-pill .evs-x{background:rgba(255,255,255,.1);border:0;color:inherit;border-radius:999px;padding:4px 10px;font:inherit}'+
 '#txt.evs-follow>*:not(.evs-act):not(.start):not(.end){opacity:.32;transition:opacity .25s}'+
 '#txt.evs-follow>.evs-act{opacity:1;transition:opacity .15s}'+
 '#txt.evs-follow>.sec.evs-act{text-shadow:0 0 18px currentColor}';
document.head.append(css);
boot();
})();
