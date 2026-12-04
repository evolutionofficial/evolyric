/* EvoSync core (versi script biasa untuk app Evo lain). Sumber: github.com/evolutionofficial/EvoSync public/js/evosync.js. Jangan edit di sini. */
(function(){
// EvoSync core — modul sinkron yang bisa dipakai ulang oleh EvoLyric, EvoBeat, EvoChord.
// Dipakai dengan supabase-js client yang sudah login (project EvoLyric).
//
//   const sync = new EvoSync(supabase, { app: 'evobeat' });
//   await sync.syncClock();
//   await sync.host('Gig Sabtu')   // atau: await sync.join(kode)
//   sync.addEventListener('state', e => ...)
//   sync.play({ bpm: 120, beatsPerBar: 4, countInBars: 1 })   // host saja
//
// Model waktu: semua perangkat memakai "jam server" (ms epoch dari Postgres).
// State transport = { playing, bpm, beatsPerBar, anchorAt, anchorBeat, rev }
// Ketukan ke-k terjadi pada  anchorAt + (k - anchorBeat) * 60000 / bpm   (jam server).
// Host tidak pernah kirim "mulai sekarang", selalu "mulai pada jam X" yang sedikit di depan,
// jadi delay internet ketutup selama lebih kecil dari lead time.

const DEFAULT_STATE = { playing: false, bpm: 120, beatsPerBar: 4, anchorAt: 0, anchorBeat: 0, rev: 0 };

class EvoSync extends EventTarget {
  constructor(sb, { app = 'evosync', leadMs = 900, timeUrl } = {}) {
    super();
    if (timeUrl !== undefined) this.timeUrl = timeUrl; // URL jam edge (absolut) untuk app lain; default: cek /api/time di origin sendiri
    this.sb = sb;
    this.app = app;
    this.leadMs = leadMs;            // jarak aman untuk kiriman lewat cloud
    this.offset = 0;                 // serverNow = performance.now() + offset
    this.rtt = null;                 // round-trip terbaik (ms)
    this.clockReady = false;
    this.session = null;             // { id, code, host, hostName, isHost }
    this.state = { ...DEFAULT_STATE };
    this.peers = [];
    this.channel = null;
    this._clockTimer = null;
  }

  // ---------- Jam ----------
  serverNow() { return performance.now() + this.offset; }

  // Satu sampel jam. Utamakan /api/time di Cloudflare (server terdekat, RTT kecil = error kecil);
  // cadangan: rpc sync_now di Supabase (Tokyo, RTT besar).
  async _sample() {
    const t0 = performance.now();
    let server;
    if (this.timeUrl) {
      const r = await fetch(this.timeUrl, { cache: 'no-store' });
      server = (await r.json()).t;
    } else {
      const { data, error } = await this.sb.rpc('sync_now');
      if (error) throw error;
      server = Number(data);
    }
    const t1 = performance.now();
    return { rtt: t1 - t0, offset: server - (t0 + t1) / 2, at: t1 };
  }

  // Error maksimal satu sampel = RTT/2. Kita kumpulkan banyak sampel, simpan riwayat beberapa menit,
  // lalu pakai sampel ber-RTT paling kecil. Jadi tiap kali diulang hasilnya stabil, nggak loncat-loncat.
  async syncClock(samples = 12) {
    if (this.timeUrl === undefined) this.timeUrl = await this._probeTimeUrl();
    this._hist = this._hist || [];
    for (let i = 0; i < samples; i++) {
      const s = await this._sample();
      if (i < 2) continue; // 2 sampel pertama buat manasin koneksi (DNS/TLS)
      this._hist.push(s);
    }
    const now = performance.now();
    // drift jam HP kecil, tapi tetap buang sampel yang lebih dari 5 menit
    this._hist = this._hist.filter(s => now - s.at < 300000).sort((a, b) => a.rtt - b.rtt).slice(0, 40);
    const minRtt = this._hist[0].rtt;
    const good = this._hist.filter(s => s.rtt <= minRtt + 4);
    const offsets = good.map(s => s.offset).sort((a, b) => a - b);
    const target = offsets[Math.floor(offsets.length / 2)]; // median, tahan sampel nyasar
    if (!this.clockReady || !this.state.playing) this.offset = target;
    else this.offset += Math.max(-2, Math.min(2, target - this.offset)); // saat main: geser pelan, max 2 ms
    this.rtt = minRtt;
    this.clockReady = true;
    this._emit('clock', { offset: this.offset, rtt: this.rtt, source: this.timeUrl ? 'edge' : 'db' });
    return { offset: this.offset, rtt: this.rtt };
  }

  async _probeTimeUrl() {
    try {
      const r = await fetch('/api/time', { cache: 'no-store' });
      const j = await r.json();
      if (typeof j.t === 'number') return '/api/time';
    } catch {}
    return null;
  }

  startClockLoop(everyMs = 20000) {
    clearInterval(this._clockTimer);
    this._clockTimer = setInterval(() => { this.syncClock(6).catch(() => {}); }, everyMs);
  }

  // ---------- Hitungan ketukan ----------
  beatMs(st = this.state) { return 60000 / st.bpm; }
  beatTime(k, st = this.state) { return st.anchorAt + (k - st.anchorBeat) * this.beatMs(st); }
  beatAt(serverMs, st = this.state) { return st.anchorBeat + (serverMs - st.anchorAt) / this.beatMs(st); }

  // ---------- Sesi ----------
  async host(name = null, bandId = null) {
    await this.leave();
    const { data, error } = await this.sb.from('sync_sessions')
      .insert({ app: this.app, name, state: DEFAULT_STATE, band_id: bandId })
      .select('id, join_code, host, state').single();
    if (error) throw error;
    this.session = { id: data.id, code: data.join_code, host: data.host, hostName: 'Kamu', isHost: true };
    this.state = { ...DEFAULT_STATE, ...data.state };
    await this._subscribe();
    this._emit('session', this.session);
    this._emit('state', this.state);
    return this.session;
  }

  async join(code) {
    const clean = String(code).trim().toUpperCase().replace(/^.*[?&]JOIN=/, '').replace(/[^A-Z0-9]/g, '');
    return this._enter(() => this.sb.rpc('sync_join', { p_code: clean, p_app: this.app }), clean);
  }

  // Gabung otomatis ke sesi band (tanpa scan). sessionId dari activeBandSession().
  async joinBandSession(sessionId) {
    return this._enter(() => this.sb.rpc('sync_join_band', { p_session: sessionId, p_app: this.app }), null);
  }

  async _enter(call, code) {
    await this.leave();
    const { data, error } = await call();
    if (error) throw new Error(evsFriendlyError(error.message));
    const row = Array.isArray(data) ? data[0] : data;
    const me = (await this.sb.auth.getUser()).data.user;
    this.session = { id: row.session_id, code, host: row.host, hostName: row.host_name, isHost: row.host === me?.id };
    this.state = { ...DEFAULT_STATE, ...(row.state || {}) };
    await this._subscribe();
    this._emit('session', this.session);
    this._emit('state', this.state);
    // minta state terbaru dari host (kalau host lagi online)
    this.channel?.send({ type: 'broadcast', event: 'hello', payload: {} });
    return this.session;
  }

  // ---------- Band ----------
  // Akun penguji (selama EvoSync masih uji coba). Dipakai app untuk menyembunyikan tombol bagi akun lain.
  async isTester() {
    try { const { data, error } = await this.sb.rpc('sync_is_tester'); return !error && data === true; } catch { return false; }
  }

  async myBands() {
    const { data, error } = await this.sb.rpc('sync_my_bands');
    if (error) throw new Error(evsFriendlyError(error.message));
    return data || [];
  }

  async createBand(name) {
    const { data, error } = await this.sb.from('sync_bands').insert({ name: String(name).trim() }).select('id').single();
    if (error) throw new Error(evsFriendlyError(error.message));
    return data.id;
  }

  async renameBand(bandId, name) {
    const { error } = await this.sb.from('sync_bands').update({ name: String(name).trim() }).eq('id', bandId);
    if (error) throw new Error(evsFriendlyError(error.message));
  }

  async deleteBand(bandId) {
    const { error } = await this.sb.from('sync_bands').delete().eq('id', bandId);
    if (error) throw new Error(evsFriendlyError(error.message));
  }

  async addBandMember(bandId, userId) {
    const { error } = await this.sb.rpc('sync_band_add', { p_band: bandId, p_user: userId });
    if (error) throw new Error(evsFriendlyError(error.message));
  }

  // keluarkan anggota (MD) atau keluar sendiri (userId = id sendiri)
  async removeBandMember(bandId, userId) {
    const { error } = await this.sb.from('sync_band_members').delete().eq('band_id', bandId).eq('user_id', userId);
    if (error) throw new Error(evsFriendlyError(error.message));
  }

  // Sesi band yang sedang jalan untuk saya (null kalau tidak ada)
  async activeBandSession() {
    const { data, error } = await this.sb.rpc('sync_active_for_me');
    if (error) return null;
    return (data && data[0]) || null;
  }

  // Pantau sesi band dan gabung otomatis. onJoin(session) dipanggil setelah tersambung.
  // Cek tiap pollMs dan saat app kembali terlihat. Tidak melakukan apa-apa kalau sudah ada sesi.
  watchBands({ pollMs = 8000, onJoin, onError } = {}) {
    this.unwatchBands();
    const tick = async () => {
      if (this._watchBusy || this.session || document.visibilityState === 'hidden') return;
      this._watchBusy = true;
      try {
        const a = await this.activeBandSession();
        if (a && !this.session) { await this.joinBandSession(a.session_id); onJoin && onJoin(this.session, a); }
      } catch (e) { onError && onError(e); } finally { this._watchBusy = false; }
    };
    this._watchVis = () => { if (document.visibilityState === 'visible') tick(); };
    document.addEventListener('visibilitychange', this._watchVis);
    this._watchTimer = setInterval(tick, pollMs);
    tick();
  }

  unwatchBands() {
    clearInterval(this._watchTimer); this._watchTimer = null;
    if (this._watchVis) document.removeEventListener('visibilitychange', this._watchVis);
    this._watchVis = null;
  }

  async leave() {
    if (this.channel) { await this.sb.removeChannel(this.channel); this.channel = null; }
    if (this.session && !this.session.isHost) {
      const me = (await this.sb.auth.getUser()).data.user;
      await this.sb.from('sync_members').delete().eq('session_id', this.session.id).eq('user_id', me?.id);
    }
    if (this.session?.isHost) {
      await this.sb.from('sync_sessions').update({ closed: true }).eq('id', this.session.id);
    }
    this.session = null;
    this.peers = [];
    this._emit('session', null);
  }

  async _subscribe() {
    // channel privat butuh token login; kirim eksplisit (supabase-js lama tidak mengisi sendiri)
    const tok = (await this.sb.auth.getSession()).data.session?.access_token;
    if (tok) this.sb.realtime.setAuth(tok);
    const me = (await this.sb.auth.getUser()).data.user;
    const profile = (await this.sb.from('profiles').select('display_name, username').eq('id', me.id).maybeSingle()).data;
    const ch = this.sb.channel('sync:' + this.session.id, {
      config: { private: true, broadcast: { self: false, ack: false }, presence: { key: me.id } },
    });
    ch.on('broadcast', { event: 'state' }, ({ payload }) => {
      if (payload.rev >= this.state.rev) { this.state = payload; this._emit('state', this.state); }
    });
    ch.on('broadcast', { event: 'hello' }, () => {
      if (this.session?.isHost) this._broadcast();
    });
    ch.on('presence', { event: 'sync' }, () => {
      const ps = ch.presenceState();
      this.peers = Object.values(ps).map(list => list[0]).filter(Boolean);
      this._emit('peers', this.peers);
    });
    await new Promise((resolve, reject) => {
      ch.subscribe(async (status, err) => {
        if (status === 'SUBSCRIBED') {
          await ch.track({ name: profile?.display_name || profile?.username || me.email, app: this.app, host: !!this.session?.isHost, rtt: Math.round(this.rtt ?? 0) });
          resolve();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') reject(err || new Error('Gagal konek realtime'));
      });
    });
    this.channel = ch;
  }

  // ---------- Transport (host) ----------
  play({ bpm = this.state.bpm, beatsPerBar = this.state.beatsPerBar, countInBars = 1 } = {}) {
    this._requireHost();
    const at = this.serverNow() + this.leadMs;
    this._setState({ playing: true, bpm, beatsPerBar, anchorAt: at, anchorBeat: -countInBars * beatsPerBar });
  }

  stop() {
    this._requireHost();
    this._setState({ playing: false });
  }

  // ganti tempo saat jalan: berlaku mulai ketukan pertama setelah lead time, hitungan ketukan tetap nyambung
  setTempo(bpm, beatsPerBar = this.state.beatsPerBar) {
    this._requireHost();
    bpm = Math.max(20, Math.min(320, Number(bpm) || 120));
    if (!this.state.playing) return this._setState({ bpm, beatsPerBar });
    const k = Math.ceil(this.beatAt(this.serverNow() + this.leadMs));
    const at = this.beatTime(k);
    this._setState({ bpm, beatsPerBar, anchorAt: at, anchorBeat: k });
  }

  // Host app lain (mis. EvoBeat) bisa menaruh data apa pun di state: lagu, jadwal section, dll.
  publish(patch) { this._requireHost(); this._setState(patch); }

  _setState(patch) {
    this.state = { ...this.state, ...patch, rev: (this.state.rev || 0) + 1 };
    this._emit('state', this.state);
    this._broadcast();
    this.sb.from('sync_sessions').update({ state: this.state }).eq('id', this.session.id).then(() => {});
  }

  _broadcast() {
    this.channel?.send({ type: 'broadcast', event: 'state', payload: this.state });
  }

  _requireHost() { if (!this.session?.isHost) throw new Error('Hanya host yang bisa mengatur transport'); }
  _emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
}

function evsFriendlyError(msg) {
  if (msg.includes('not_friends')) return 'Kamu belum berteman dengan host. Tambahkan teman dulu di EvoLyric.';
  if (msg.includes('session_not_found')) return 'Sesi nggak ketemu atau sudah berakhir.';
  if (msg.includes('not_signed_in')) return 'Login dulu ya.';
  if (msg.includes('band_full')) return 'Band sudah penuh untuk paket kamu.';
  if (msg.includes('band_not_found')) return 'Band nggak ketemu.';
  if (msg.includes('not_in_band')) return 'Kamu bukan anggota band ini.';
  if (msg.includes('cannot_add_self')) return 'Kamu sudah otomatis jadi MD band ini.';
  if (msg.includes('uji coba')) return 'EvoSync masih uji coba, khusus akun undangan.';
  return msg;
}
window.EvoSync=EvoSync;})();
