/* CPUプレイヤー(ひとりで試す用)
 *
 * 本物の参加者と同じメッセージをホストとやり取りするだけの、スマホの中の「にせ参加者」。
 * 通信はしない。ホストから届いた内容を見て、人間っぽい間をあけて返事をする。
 */
(function(){
'use strict';
const rnd = Math.random;
const ri = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));
const gauss = () => { let u = 0, v = 0; while(!u) u = rnd(); while(!v) v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };

// id: このCPUの番号 / send(obj): ホストへ送る / chat(obj): チャットを送る
function make(id, send, chat){
  let gid = null, timers = [], ivs = [];
  const later = (fn, ms) => { const t = setTimeout(fn, Math.max(0, ms)); timers.push(t); return t; };
  const every = (fn, ms) => { const t = setInterval(fn, ms); ivs.push(t); return t; };
  function clear(){ timers.forEach(clearTimeout); ivs.forEach(clearInterval); timers = []; ivs = []; }
  let S = {};                                   // ゲームごとの状態

  // ---------------- DRAW ----------------
  const tap = {
    begin(){ later(() => send({ t: 'down' }), ri(400, 1800)); },
    msg(m){
      if(m.t === 'go' && Number.isInteger(m.r)){
        const wait = m.at - performance.now();
        if(rnd() < .04) later(() => send({ t: 'foul', r: m.r }), wait * rnd());          // たまにフライング
        else{ const ms = 190 + Math.abs(gauss()) * 90 + rnd() * 60; later(() => send({ t: 'rt', r: m.r, ms: Math.round(ms * 10) / 10 }), wait + ms); }
      }else if(m.t === 'tie' && Array.isArray(m.ids) && m.ids.includes(id)){
        later(() => send({ t: 'down' }), 2400 + ri(200, 1200));
      }
    }
  };

  // ---------------- BLIND ----------------
  const stop = {
    begin(){},
    msg(m){
      if(m.t === 'go' && Number.isInteger(m.T)){
        const ms = Math.max(1000, m.T * 1000 + gauss() * 1300);
        later(() => send({ t: 'rt', ms: Math.round(ms * 10) / 10 }), ri(800, 3500) + ms);
      }
    }
  };

  // ---------------- THUMBS ----------------
  const ise = {
    begin(){},
    msg(m){
      if(m.t === 'rnd' && Number.isInteger(m.r) && Array.isArray(m.alive) && m.alive.includes(id)){
        const n = m.alive.length, p = ri(0, 2);
        let others = 0; for(let i = 1; i < n; i++) others += ri(0, 2);          // ほかの人を当てずっぽうで読む
        const gs = Math.max(0, Math.min(2 * n, p + others));
        later(() => send({ t: 'pk', r: m.r, p, gs }), ri(1500, 7000));
      }
    }
  };

  // ---------------- CORE ----------------
  const core = {
    begin(){ S.core = { holding: false, ka: 0, hold: 0 }; },
    msg(m){
      const c = S.core;
      if(m.t === 'st'){
        if(m.holder !== id){ c.holding = false; clearInterval(c.ka); clearTimeout(c.hold); return; }
        if(m.ph === 'idle' && !c.holding){
          later(() => {
            if(c.holding) return;
            c.holding = true; const t0 = performance.now(), n = ri(1, 1e6);
            send({ t: 'press', n });
            c.ka = every(() => send({ t: 'ka', n }), 400);
            // 人間のスマホと同じように、ドッキリ(約35%)とフェイクのヒビを起こす
            if(rnd() < .35) later(() => { if(c.holding) send({ t: 'sfx', s: ri(0, 2) }); }, 200 + rnd() * 650);
            later(() => { if(c.holding) send({ t: 'sfx', f: Math.round((.35 + rnd() * .65) * 100) / 100, d: ri(120, 380) }); }, 500 + rnd() * 200);
            c.hold = later(() => { clearInterval(c.ka); c.holding = false; send({ t: 'release', n, held: Math.round(performance.now() - t0) }); }, 1700 + rnd() * 3800);
          }, ri(700, 2200));
        }else if(m.ph === 'choose' && Array.isArray(m.elig) && m.elig.length){
          later(() => send({ t: 'pass', to: m.elig[ri(0, m.elig.length - 1)] }), ri(800, 2400));
        }
      }else if(m.t === 'boom'){ clearInterval(c.ka); clearTimeout(c.hold); c.holding = false; }
    }
  };

  // ---------------- FLIP ----------------
  // 人間らしく: 小さい数字ほどよく覚えている(大きい数字はうろ覚え)。ほかの人のまちがいも少し覚える
  const flipMem = v => .97 * Math.pow(.9, v - 1);
  const flip = {
    begin(){ S.fl = { pos: new Map(), sk: .8 + rnd() * .4 }; },     // pos: 数字 → 覚えた場所
    msg(m){
      const a = S.fl;
      if(m.t === 'show' && Array.isArray(m.cards)){
        m.cards.forEach((v, i) => {
          if(rnd() >= Math.min(.98, flipMem(v) * a.sk)) return;
          // たまに、となりの場所と覚えちがえる
          const j = rnd() < .12 ? Math.max(0, Math.min(m.cards.length - 1, i + (rnd() < .5 ? -1 : 1))) : i;
          a.pos.set(v, j);
        });
      }else if(m.t === 'flip' && m.ok === false && Number.isInteger(m.i) && m.i >= 0 && Number.isInteger(m.v)){
        if(rnd() < .85) a.pos.set(m.v, m.i);
      }else if(m.t === 'turn' && m.id === id && Number.isInteger(m.k) && Array.isArray(m.up)){
        const up = new Set(m.up), down = [];
        for(let i = 0; i < 30; i++) if(!up.has(i)) down.push(i);
        let i = a.pos.get(m.need);
        const sure = Number.isInteger(i) && !up.has(i);
        if(!sure){
          // 知らないときは、ほかの数字だと分かっている場所をさけて当てずっぽう
          const known = new Set(); a.pos.forEach((p, v) => { if(v !== m.need) known.add(p); });
          const c = down.filter(x => !known.has(x));
          i = (c.length ? c : down)[ri(0, (c.length ? c : down).length - 1)];
        }
        later(() => send({ t: 'pick', k: m.k, i }), sure ? ri(900, 2600) : ri(2500, 6500));
      }
    }
  };

  // ---------------- ARENA ----------------
  const score = c => c.a + c.d + c.h + (c.u ? 3 : 0);       // UR(固有能力つき)は少し高く見る
  const arena = {
    begin(){ S.ar = { n: 0, t: 0, mi: 0 }; },
    msg(m){
      const a = S.ar;
      if(m.t === 'me' && Array.isArray(m.p)){
        clearTimeout(a.t);
        if(m.end) return;
        a.t = later(() => {
          if(m.pend){
            let slot = -1;
            if(m.pend.k === 'ch'){
              let wi = 0; m.p.forEach((c, i) => { if(score(c) < score(m.p[wi])) wi = i; });
              if(score(m.pend.c) > score(m.p[wi])) slot = wi;
            }else if(m.pend.w){
              // 武器と同じ系統(一番高いステ)のキャラに付けたい
              const top = c => { const mx = Math.max(c.a, c.d, c.h); return c.a === mx ? 'a' : c.d === mx ? 'd' : 'h'; };
              const fit = m.p.findIndex(c => !c.w && top(c) === m.pend.w.t), free = m.p.findIndex(c => !c.w);
              if(fit >= 0) slot = fit;
              else if(free >= 0) slot = free;
              else{ let li = 0; m.p.forEach((c, i) => { if(c.w.v < m.p[li].w.v) li = i; }); if(m.p[li].w.v < m.pend.w.v) slot = li; }
            }
            send({ t: 'dec', slot, n: ++a.n });
          }else if(m.tk > 0){
            const r = rnd(), can = m.p.map((c, i) => c.sk.lv < 5 ? i : -1).filter(i => i >= 0);
            if(r < .45) send({ t: 'act', a: 'ch', n: ++a.n });
            else if(r < .78 || !can.length) send({ t: 'act', a: 'wp', n: ++a.n });
            else send({ t: 'act', a: 'sk', slot: can[ri(0, can.length - 1)], n: ++a.n });
          }
        }, ri(700, 3000));
      }else if(m.t === 'ms' && m.a && m.b && Number.isInteger(m.mi)){
        const side = m.a.id === id ? 0 : m.b.id === id ? 1 : -1;
        if(side < 0) return;
        const us = side === 0 ? m.a.u : m.b.u;
        us.forEach((u, i) => { if(u) later(() => send({ t: 'use', mi: m.mi, u: side * us.length + i }), ri(3000, 22000)); });
      }
    }
  };

  // ---------------- RACE ----------------
  const RS = () => window.NomiGames && window.NomiGames.race ? window.NomiGames.race._sim : null;
  const race = {
    begin(){ S.rc = { n: 0, t: 0, r: -1, me: -1, R: null, wait: false, bias: ri(0, 3) }; },
    msg(m){
      const a = S.rc, SIM = RS(); if(!SIM) return;
      if(m.t === 'me' && m.car && Array.isArray(m.car.st)){
        clearTimeout(a.t);
        if(m.end) return;
        if(m.sk){
          // スキル: 候補からランダム
          // 雨の予報(60%以上)があれば、ハイグリップを選びやすい
          if(!m.car.sk && Array.isArray(m.skc) && m.skc.length){
            const wet = Array.isArray(m.wx) && m.wx.some(p => Number.isFinite(p) && p >= 60);
            const c = m.skc;
            const k = wet && c.includes('grip') && rnd() < .5 ? 'grip' : c[ri(0, c.length - 1)];
            a.t = later(() => send({ t: 'skp', k, n: ++a.n }), ri(1500, 6000));
          }
          return;
        }
        if(m.tk <= 0) return;
        a.t = later(() => {
          // 体力: たいてい60を切ったら休む(たまに無理をする)。終わり間際は休まない
          const hp = m.car.hp, endSoon = Number.isFinite(m.rem) && m.rem < 12000;
          // 好調なら、体力が少し足りなくても賭ける(たまに)
          if(Number.isInteger(m.hot) && m.hot >= 0 && m.hot <= 2 && (hp >= 40 || endSoon) && rnd() < .85){ send({ t: 'act', a: 'tr', i: m.hot, n: ++a.n }); return; }
          if(!endSoon && (hp < 35 || (hp < 60 && rnd() < .8))){ send({ t: 'act', a: 'rs', n: ++a.n }); return; }
          // 上げる: 一番低いもの(性格で、どれか1つを少しひいき)
          // 使う体力が少ない強化を少しひいきする(5少ないごとに1つ低いのと同じあつかい)
          const hc = m.hc && Array.isArray(m.hc.c) && m.hc.c.length === 3 && m.hc.c.every(Number.isFinite) ? m.hc.c : [25, 25, 25];
          const st = m.car.st.map((v, i) => v - (i === a.bias ? 3 : 0) + (hc[i] - 25) / 5);
          let i = st.indexOf(Math.min(...st)); if(rnd() < .2) i = ri(0, 2);
          send({ t: 'act', a: 'tr', i, n: ++a.n });
        }, ri(700, 3000));
      }else if(m.t === 'rgo' && Array.isArray(m.cars) && m.c){
        a.r = m.r; a.me = m.cars.findIndex(x => x && x.id === id); a.R = SIM.newRace(m.c, []); a.wait = false;
      }else if(m.t === 'rs' && a.R && m.r === a.r && a.me >= 0 && Array.isArray(m.c) && m.c[a.me]){
        // 直線でニトロを使う(少し迷う間をあける)
        const x = m.c[a.me], d = x[0] / 10, fl = x[2], nl = (fl >> 3) & 3;
        if(a.wait || nl <= 0 || (fl & 3)) return;
        const i = SIM.segIdx(a.R, d); if(i < 0) return;
        const seg = a.R.c.s[i], left = a.R.st[i] + seg[1] - d;
        if(seg[0] === 's' && left > 150 && d > 60 && rnd() < .45){
          a.wait = true;
          later(() => { send({ t: 'nit', r: a.r, n: ++a.n }); later(() => { a.wait = false; }, 1500); }, ri(150, 900));
        }
      }
    }
  };

  // ---------------- TWIST ----------------
  // 問題の種類ごとの考える時間 + お題が変わったときの迷い。ときどき おてつき
  const twist = {
    begin(){},
    msg(m){
      const W = window.NomiGames && window.NomiGames.twist;
      if(!W || m.t !== 'go' || !Number.isInteger(m.seed) || !Number.isFinite(m.at)) return;
      const G = W._gen(m.seed), base = 600 + rnd() * 350, COST = { col: 330, dir: 160, num: 380 }, prev = {}, lim = W._cfg.LIM_MS - 300;
      let t = 0;
      for(let k = 0; k < G.qs.length; k++){
        const q = G.qs[k], sw = prev[q.t] && prev[q.t] !== q.mode; prev[q.t] = q.mode;
        let rt = base + COST[q.t] + Math.abs(gauss()) * 200 + (sw ? 250 : 0), err = .06 + (sw ? .1 : 0);
        while(rnd() < err){ const at = t + rt * .7; later(() => send({ t: 'ng', k }), m.at + at - performance.now()); rt += W._cfg.LOCK_MS + 250 + rnd() * 300; err *= .4; }
        t += rt;
        if(t > lim) break;
        const ms = Math.round(t), c = q.ans;
        later(() => send({ t: 'ok', k, c, ms }), m.at + ms - performance.now());
      }
    }
  };

  // ---------------- TRACE ----------------
  // 耐える時間を、苦手〜得意のばらつきから決める(ふつう 約19秒)
  const trace = {
    begin(){},
    msg(m){
      if(m.t !== 'go' || !Number.isFinite(m.at)) return;
      const s = Math.max(3, 19 * Math.exp(gauss() * .55));
      if(s >= 60) return;
      const ms = Math.round(s * 1000);
      later(() => send({ t: 'out', ms }), m.at + ms - performance.now());
    }
  };

  // ---------------- JACKPOT ----------------
  // スロット: 性格(育て方)で ねらう属性を決める。目押しは少しずれる(ときどき押すのが遅れる)
  // 記録はスロットタイムの途中で送る。バトル: 自分の得意 / 相手の得意に強い属性 / 半々 / でたらめ をねらって STOP
  const SL = () => window.NomiGames && window.NomiGames.slot ? window.NomiGames.slot._eng : null;
  // いちばん多い属性(同じ数なら pref を選ぶ)
  const slTop = (lv, pref) => { const mx = Math.max(...lv); return Number.isInteger(pref) && lv[pref] === mx ? pref : lv.indexOf(mx); };
  const slFlat = lv => lv.every(v => v === lv[0]);
  function slStop(a, k, w, delay){
    const X = SL(), b = a.bt; if(!X || !b) return;
    let want = -1;
    if(a.bs === 'main') want = slTop(b.lv, a.home);
    else if(a.bs === 'counter') want = X.WEAK(slTop(b.ol));
    else if(a.bs === 'mix') want = rnd() < .5 ? slTop(b.lv, a.home) : X.WEAK(slTop(b.ol));
    const n = X.B.BR, idx = [];
    b.reel.forEach((v, j) => { if(v === want) idx.push(j); });
    let p = ri(0, n - 1);
    if(idx.length){ p = idx[ri(0, idx.length - 1)]; const d = rnd(); if(d < .15) p--; else if(d < .3) p++; p = ((p % n) + n) % n; }
    const ww = Number.isFinite(w) ? w : 3000;
    later(() => send({ t: 'stop', r: b.r, k, p }), delay + ri(450, Math.max(500, ww - 700)));
  }
  const slot = {
    begin(){ S.sl = { sty: ['mono', 'dual', 'counter', 'mix'][ri(0, 3)], home: ri(0, 4), bs: ['main', 'counter', 'mix', 'rand'][ri(0, 3)], bt: null }; },
    msg(m){
      const a = S.sl, X = SL(); if(!X) return;
      if(m.t === 'rb' && Number.isInteger(m.r) && Array.isArray(m.ps) && Array.isArray(m.pr) && Number.isFinite(m.rem)){
        const me = m.ps.find(x => Array.isArray(x) && x[0] === id); if(!me) return;
        const seed = me[1], st = { lv: me[2].slice(), co: me[9], jp: me[10], ch: me[3].map(i => X.CH_KEYS[i]) };
        const pr = m.pr.find(x => Array.isArray(x) && (x[0] === id || x[1] === id));
        const oid = !pr ? -1 : pr[0] === id ? (pr[1] === -1 ? pr[2] : pr[1]) : pr[0];
        const op = m.ps.find(x => Array.isArray(x) && x[0] === oid);
        const ctr = op && !slFlat(op[2]) ? X.WEAK(slTop(op[2])) : a.home;      // 相手がまだ同じステータスなら、自分の好きな属性
        let c = -1;
        if(m.cr === 1 && st.ch.length < 3){ const off = X.offerOf(st, seed, m.r); c = ri(0, off.length - 1); X.pickCharm(st, off[c]); }
        const press = (i, want) => { const idx = []; X.REELS[i].forEach((v, j) => { if(v === want) idx.push(j); }); let p = idx[ri(0, idx.length - 1)] - ri(0, 2); if(rnd() < .12) p += 3; return ((p % X.RN) + X.RN) % X.RN; };
        const sp = [];
        for(let k = 0; st.co > 0; k++){
          st.co--;
          const tg = a.sty === 'mono' ? a.home : a.sty === 'dual' ? (k % 2 ? a.home : X.GEN(a.home)) : a.sty === 'counter' ? ctr : (k % 2 ? slTop(st.lv, a.home) : ctr);
          const pl = X.plan(st, seed, m.r, k, tg), syms = [], e = [tg];
          for(let i = 0; i < 3; i++){ const p = press(i, pl.mode === 'ch' ? X.SEVEN : tg); const s = X.stopReel(pl, i, p, syms); e.push(p); syms.push(X.REELS[i][(p + s) % X.RN]); }
          X.finishSpin(st, pl, syms);
          sp.push(e);
        }
        later(() => send({ t: 'log', r: m.r, c, sp }), Math.min(m.rem - 1500, ri(18000, 44000)));
      }else if(m.t === 'bt' && Array.isArray(m.f)){
        const fi = m.f.findIndex(x => Array.isArray(x) && (x[0] === id || x[4] === id));
        if(fi < 0){ a.bt = null; return; }
        const x = m.f[fi], side = x[0] === id ? 0 : 1;
        const lv = side ? x[5] : x[1], ol = side ? x[1] : x[5];
        if(!Array.isArray(lv) || !Array.isArray(ol)){ a.bt = null; return; }
        a.bt = { r: m.r, fi, lv, ol, reel: X.battleReel(lv), mk: m.mk, done: false };
      }else if(m.t === 'cl' && a.bt && m.r === a.bt.r && m.k === 0){
        slStop(a, 0, m.w, 0);
      }else if(m.t === 'cr' && a.bt && m.r === a.bt.r && Array.isArray(m.x) && Number.isInteger(m.k)){
        const x = m.x[a.bt.fi];
        if(!Array.isArray(x) || x[6] <= 0 || x[7] <= 0 || m.k + 1 >= a.bt.mk) a.bt.done = true;
        if(!a.bt.done && m.nx > 0) slStop(a, m.k + 1, m.w, m.nx);
      }
    }
  };

  const G = { tap, stop, ise, core, flip, twist, trace, arena, race, slot };
  // チャット: 人(CPU以外)がスタンプや一言を送ったら、たまにスタンプで返す(連投はしない)
  const REPLY = ['😂', '😭', '😱', '🔥', '👏', '🙏', '😎', '🤯'];
  let lastChat = 0;
  function onChat(o){
    if(!chat || o.id === id || o.id !== 0) return;
    if(rnd() > .35 || performance.now() - lastChat < 6000) return;
    lastChat = performance.now();
    setTimeout(() => chat({ t: 'chat', k: 's', v: REPLY[ri(0, REPLY.length - 1)] }), ri(700, 2600));
  }
  return {
    recv(o){
      if(!o || typeof o.t !== 'string') return;
      if(o.t === 'chat'){ onChat(o); return; }
      if(o.t === 'begin' && G[o.g]){ clear(); S = {}; gid = o.g; G[gid].begin(); return; }
      if(o.t === 'lobby' || o.t === 'closed'){ clear(); gid = null; return; }
      if(gid && o.g === gid) G[gid].msg(o);
    },
    stop(){ clear(); gid = null; }
  };
}
window.NomiBots = { make };
})();
