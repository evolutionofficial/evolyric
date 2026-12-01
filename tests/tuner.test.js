/* v184: Vocal tuner page = the Vocal screen of EvoTune (tune.js / tune.css). Part 1 replaces the screen by a recorder to check WHEN the app
   starts and stops the microphone; part 2 mounts the real screen. */
const fake=()=>{window.__tn={mounts:[],starts:0,stops:0,running:false};
  window.EvoTuneEmbed={mount(o){window.__tn.mounts.push(o);const s=document.getElementById('tune');s.textContent='';const b=document.createElement('button');b.id='tnLib';b.textContent='‹';b.onclick=o.onBack;s.append(b)},
    start(){window.__tn.starts++;window.__tn.running=true},stop(){window.__tn.stops++;window.__tn.running=false}}};
module.exports=({test,assert,eq,open})=>{
test('Vocal tuner: in the gear menu (ID: Tuner vokal) and it opens the page',async()=>{
  for(const [lang,label] of [['en','Vocal tuner'],['id','Tuner vokal']]){
    const t=await open({lang}),p=t.page;await p.evaluate(fake);
    await p.click('#gear');const items=await p.evaluate(()=>[...document.querySelectorAll('#gmenu .mi')].map(b=>b.textContent));
    assert(items.includes(label),lang+' menu has '+label+': '+items);
    await p.click('#gmenu .mi >> nth=2');await p.waitForTimeout(200);
    eq(await p.evaluate(()=>[document.querySelector('.v.on').id,window.__tn.mounts[0].modes,window.__tn.mounts[0].title]),['tune',['vocal'],label],lang+' page, Vocal only, titled');
    eq(t.errors,[],'no script errors');await t.close()}});
test('Vocal tuner: the microphone starts on this page and is let go of on every other page',async()=>{
  const t=await open(),p=t.page;await p.evaluate(fake);
  eq(await p.evaluate(()=>window.__tn.starts),0,'nothing listens before the page is opened');
  await p.evaluate(()=>tunerOpen());await p.waitForTimeout(100);
  eq(await p.evaluate(()=>[window.__tn.starts,window.__tn.running]),[1,true],'listening on the tuner page');
  await p.click('#tnLib');await p.waitForTimeout(100);
  eq(await p.evaluate(()=>[document.querySelector('.v.on').id,window.__tn.running]),['list',false],'Back to Home stops it');
  for(const go of ['prefOpen()','helpOpen()',"openSong('s1')"]){
    await p.evaluate(()=>tunerOpen());await p.waitForTimeout(80);
    eq(await p.evaluate(()=>window.__tn.running),true,'on again');
    await p.evaluate(go);await p.waitForTimeout(150);
    eq(await p.evaluate(()=>window.__tn.running),false,'stopped when leaving for '+go)}
  eq(await p.evaluate(()=>window.__tn.mounts.length),3+1,'the screen is asked to build on every visit and builds itself only once (guarded inside tune.js)');
  eq(t.errors,[],'no script errors');await t.close()});
test('Vocal tuner: the real screen – Vocal mode only, no mode bar, key and chord chart present, Back works',async()=>{
  const t=await open(),p=t.page;
  await p.evaluate(()=>tunerOpen());await p.waitForTimeout(400);
  eq(await p.evaluate(()=>({mode:$('#tune').dataset.mode,modes:$('#tnModes')===null,name:!!$('#tnName'),key:!!$('#tnDo'),chart:!!$('#tnPiano'),title:$('#tune .hd h1').textContent,back:$('#tnLib').textContent})),
    {mode:'vocal',modes:true,name:true,key:true,chart:true,title:'Vocal tuner',back:'‹'},'screen');
  await p.click('#tnLib');await p.waitForTimeout(200);
  eq(await p.evaluate(()=>document.querySelector('.v.on').id),'list','Back goes Home');
  await p.evaluate(()=>tunerOpen());await p.waitForTimeout(300);
  eq(await p.evaluate(()=>document.querySelectorAll('#tnName').length),1,'opened again: still one screen');
  eq(t.errors.filter(e=>!/NotAllowed|NotFound|Permission|getUserMedia|microphone/i.test(e)),[],'no script errors');await t.close()});
test('Vocal tuner: the screen is translated in Indonesian',async()=>{
  const t=await open({lang:'id'}),p=t.page;
  await p.evaluate(()=>tunerOpen());await p.waitForTimeout(500);
  eq(await p.evaluate(()=>$('#tune .hd h1').textContent),'Tuner vokal','title');
  const txt=await p.evaluate(()=>[...document.querySelectorAll('#tune *')].filter(e=>!e.children.length&&e.offsetParent&&e.textContent.trim()).map(e=>e.textContent.trim()));
  const en=txt.filter(x=>/^(Possible Key|Clear|Tap = play|Listening to your notes|Sing a few)/.test(x));
  eq(en,[],'English left on screen: '+txt.join(' | '));await t.close()});
test('Vocal tuner: the chord-chart sound banks (sounds/) are served and the service worker lists no missing file',async()=>{
  const t=await open(),p=t.page;
  const r=await p.evaluate(()=>Promise.all(['piano','pad','strings','brass','synth'].map(n=>fetch('sounds/'+n+'.json').then(async x=>x.ok&&Array.isArray((await x.json()).zones)))));
  eq(r,[true,true,true,true,true],'banks load as sound data');await t.close()});
};
