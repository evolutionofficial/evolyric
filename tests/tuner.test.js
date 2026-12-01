/* v183: Vocal tuner page. The microphone engine is replaced by a recorder, so the tests check WHEN the app starts and stops the microphone. */
const fake=()=>{window.__tn={starts:0,stops:0,opts:null,running:false};
  window.EvoTuneVocal={create:o=>{window.__tn.opts=o;const t={a4:o.a4,spell:o.spell,get running(){return window.__tn.running},
    start(){window.__tn.starts++;window.__tn.running=true},stop(){window.__tn.stops++;window.__tn.running=false}};return t}}};
const upd=(p,u)=>p.evaluate(u=>window.__tn.opts.onUpdate(u),u);
module.exports=({test,assert,eq,open})=>{
test('Vocal tuner: in the gear menu (ID: Tuner vokal) and it opens the page',async()=>{
  for(const [lang,label,title] of [['en','Vocal tuner','Vocal tuner'],['id','Tuner vokal','Tuner vokal']]){
    const t=await open({lang}),p=t.page;await p.evaluate(fake);
    await p.click('#gear');const items=await p.evaluate(()=>[...document.querySelectorAll('#gmenu .mi')].map(b=>b.textContent));
    assert(items.includes(label),lang+' menu has '+label+': '+items);
    await p.click('#gmenu .mi >> nth=2');await p.waitForTimeout(200);
    eq(await p.evaluate(()=>[document.querySelector('.v.on').id,document.querySelector('#tune h1').textContent]),['tune',title],lang+' page');
    eq(t.errors,[],'no script errors');await t.close()}});
test('Vocal tuner: the microphone starts on this page and is let go of on every other page',async()=>{
  const t=await open(),p=t.page;await p.evaluate(fake);
  eq(await p.evaluate(()=>window.__tn.starts),0,'nothing listens before the page is opened');
  await p.evaluate(()=>tunerOpen());await p.waitForTimeout(100);
  eq(await p.evaluate(()=>[window.__tn.starts,window.__tn.running]),[1,true],'listening on the tuner page');
  await p.click('#tnX');await p.waitForTimeout(100);
  eq(await p.evaluate(()=>[document.querySelector('.v.on').id,window.__tn.stops,window.__tn.running]),['list',1,false],'Back to Home stops it');
  for(const go of ['prefOpen()','helpOpen()',"openSong('s1')"]){
    await p.evaluate(()=>tunerOpen());await p.waitForTimeout(80);
    eq(await p.evaluate(()=>window.__tn.running),true,'on again');
    await p.evaluate(go);await p.waitForTimeout(150);
    eq(await p.evaluate(()=>window.__tn.running),false,'stopped when leaving for '+go)}
  eq(t.errors,[],'no script errors');await t.close()});
test('Vocal tuner: shows the note, confidence and cents; settings are kept',async()=>{
  const t=await open(),p=t.page;await p.evaluate(fake);await p.evaluate(()=>tunerOpen());await p.waitForTimeout(100);
  await upd(p,{state:'tracking',name:'A',octave:3,midi:57,cents:-12.4,conf:88,ok:false});
  eq(await p.evaluate(()=>[$('#tunebody .tnNote b').textContent,$('#tunebody .tnNote sup').textContent,$('#tunebody .tnConf').textContent,$('#tunebody .tnCt').textContent,$('#tunebody .tnMsg').textContent]),
    ['A','3','88%','-12 cents','A little flat. Sing higher.'],'flat note');
  await upd(p,{state:'tracking',name:'A',octave:3,midi:57,cents:2,conf:95,ok:true});
  eq(await p.evaluate(()=>[$('#tunebody .tn').classList.contains('ok'),$('#tunebody .tnMsg').textContent]),[true,'In tune'],'in tune');
  await upd(p,{state:'held',name:'A',octave:3,midi:57,cents:2,conf:95,ok:false});
  eq(await p.evaluate(()=>[$('#tunebody .tnMsg').textContent,$('#tunebody .tnCt').textContent]),['Held',''],'held');
  await p.click('#tunebody .tnSet .grp:first-child button >> nth=1');await p.click('#tunebody .tnSet .grp:first-child button >> nth=1');
  await p.click('#tunebody .tnSet .grp:last-child button >> nth=1');
  eq(await p.evaluate(()=>JSON.parse(localStorage.getItem('evo.tuner'))),{a4:442,spell:'flat'},'saved on this device');
  eq(await p.evaluate(()=>[$('#tunebody .tnSet span').textContent]),['A4 = 442 Hz'],'A4 shown');
  await t.close()});
test('Vocal tuner: a blocked microphone says so (ID too) and a tap tries again',async()=>{
  const t=await open({lang:'id'}),p=t.page;await p.evaluate(fake);await p.evaluate(()=>tunerOpen());await p.waitForTimeout(100);
  await p.evaluate(()=>window.__tn.opts.onMic('blocked'));
  eq(await p.evaluate(()=>$('#tunebody .tnMsg').textContent),'Mikrofon diblokir. Izinkan di pengaturan browser atau ponsel, lalu ketuk di sini.','message');
  const s=await p.evaluate(()=>window.__tn.starts);await p.click('#tunebody .tnMsg');
  eq(await p.evaluate(()=>window.__tn.starts),s+1,'tap starts again');await t.close()});
};
