/* EvoSync follower: EvoLyric ikut jadwal section dari EvoBeat. EvoSync dan login dipalsukan (tanpa jaringan). */
const FAKE=`window.__fs={state:{playing:false}};
window.EvoSync=class extends EventTarget{constructor(){super();this.offset=0;this.rtt=10;this.clockReady=true;window.__fsInst=this}
 get state(){return window.__fs.state}serverNow(){return performance.now()+this.offset}
 async syncClock(){this.offset=Date.now()-performance.now();return{}}startClockLoop(){}
 async join(c){window.__fs.code=c;this.session={id:'x',code:c,isHost:false};return this.session}
 async leave(){this.session=null}};`;
module.exports=({test,assert,eq,open})=>{
  test('EvoSync band: anggota penguji tersambung otomatis tanpa kode; non-penguji tidak',async()=>{
    for(const tester of [true,false]){
      const {page,errors,close}=await open();
      await page.route('**/vendor/evosync.js',r=>r.fulfill({contentType:'text/javascript',body:FAKE+`
        window.__fs.tester=${tester};window.__fs.watched=0;
        EvoSync.prototype.isTester=async function(){return window.__fs.tester};
        EvoSync.prototype.unwatchBands=function(){};
        EvoSync.prototype.watchBands=function(o){window.__fs.watched++;this.session={id:'b',code:null,isHost:false};o.onJoin(this.session,{})};`}));
      await page.reload();await page.waitForTimeout(300);
      await page.evaluate(()=>{sb.auth.getSession=async()=>({data:{session:{access_token:'t'}}})});
      await page.waitForTimeout(1500);
      eq(await page.evaluate(()=>window.__fs.watched),tester?1:0,tester?'tester watches bands':'non-tester never watches');
      eq(!!await page.$('#evs-pill'),tester,tester?'pill shown after auto-join':'no pill for non-tester');
      eq(errors,[],'no JS errors');await close()}});

  test('EvoSync follow: tidur tanpa kode join (tidak ada pill)',async()=>{
    const {page,errors,close}=await open();
    eq(await page.$('#evs-pill'),null,'no pill without a join code');eq(errors,[],'no JS errors');await close()});

  test('EvoSync follow: buka lagu host dan highlight section sesuai jadwal',async()=>{
    const {page,ctx,errors,close}=await open();
    await page.route('**/vendor/evosync.js',r=>r.fulfill({contentType:'text/javascript',body:FAKE}));
    await ctx.addInitScript(()=>{try{sessionStorage.setItem('evosync.join','TESTCODE')}catch(e){}});
    await page.reload();await page.waitForTimeout(300);
    await page.evaluate(()=>{songs.length=0;songs.push({id:'s1',title:'Pulang ke Panggung',artist:'Nada Band',lyrics:'[Intro]\n(petik)\n\n[Verse 1]\nLampu panggung\n\n[Chorus]\nPulang\n\n[Outro]\nPulang',speed:5,font:30,cr:1,md:1});
      sb.auth.getSession=async()=>({data:{session:{access_token:'t'}}})});
    await page.waitForFunction(()=>window.__fs.code==='TESTCODE',null,{timeout:5000});
    await page.evaluate(()=>{const now=Date.now();window.__fsInst.dispatchEvent(new CustomEvent('state'));
      window.__fs.state={playing:true,song:{title:'Pulang ke Panggung',artist:'Nada Band'},secs:['Intro','Verse 1','Chorus','Outro'],
        segs:[{si:0,name:'Intro',b0:0,bars:2,barMs:500,at:now-50},{si:1,name:'Verse 1',b0:0,bars:2,barMs:500,at:now+1000},{si:2,name:'Chorus',b0:0,bars:2,barMs:500,at:now+2000}]};
      window.__fsInst.dispatchEvent(new CustomEvent('state'))});
    await page.waitForFunction(()=>cur&&cur.title==='Pulang ke Panggung',null,{timeout:3000});
    await page.waitForTimeout(250);
    eq(await page.evaluate(()=>{const a=document.querySelector('#txt .sec.evs-act');return a&&a.dataset.k}),'intro','Intro highlighted first');
    assert(/Intro/.test(await page.textContent('#evs-pill')),'pill shows the section');
    await page.waitForTimeout(1100);
    eq(await page.evaluate(()=>document.querySelector('#txt .sec.evs-act').dataset.k),'verse 1','Verse 1 after its start time');
    eq(await page.evaluate(()=>playing),false,'own auto-scroll stays off');
    await page.waitForTimeout(1000);
    eq(await page.evaluate(()=>document.querySelector('#txt .sec.evs-act').dataset.k),'chorus','Chorus next');
    await page.click('#evs-pill .evs-x');await page.waitForTimeout(100);
    eq(await page.$('#evs-pill'),null,'Leave removes the pill');
    eq(await page.$('#txt .evs-act'),null,'Leave clears the highlight');
    eq(errors,[],'no JS errors');await close()});
};
