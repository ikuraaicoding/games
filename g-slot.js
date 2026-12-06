/* JACKPOT — スロットで5つの属性(木・火・土・金・水)を育てて、1対1で戦う(ホストが審判)
 *
 * 流れ(1ラウンド)
 *  1. スロットタイム(50秒。札を選ぶラウンドは +10秒)
 *     各自のスマホの中だけで動く(このあいだは通信しない)。コインは毎ラウンド10枚(使い残しは次のラウンドへ)
 *     ねらう属性を選んでスピン → STOP を3回。そろった役で属性が伸びる
 *       役(トリプル・つながり・ペア・バラバラ)は内部の抽選で決まり、リールがすべって ねらった属性をそろえる
 *       7 のランプが光ったら チャンス(3回)。7 は自分で目押しする。777 で全部の属性アップ
 *     札を選ぶラウンド(8ラウンドなら 2・4・6)のはじめに、3つの「札」から1つ選ぶ(最大3枚)
 *  2. バトル(全員同時)。点数の近い人と当たる(奇数のときは、だれかの「影」と戦う)
 *     おたがいのバトルリール(20マス。育てた属性ほどマスが多い)を STOP で止めて、出た属性でぶつけ合う
 *     相性: 木は土に・土は水に・水は火に・火は金に・金は木に強い(有利 ×2・不利 ×0.5)
 *  3. 順位表(勝ち3点・引き分け1点。同じ点なら与えたダメージの合計)
 *  最後に、上位2人の決勝(または下位2人の最下位決定戦)を全員で見る
 *
 * 公平さ: スロットは各自のスマホで計算するが、抽選の種はホストが決め、ホストが記録(ねらった属性と止めた位置)から
 *  同じ計算をやり直してステータスを決める。バトルの計算はホストだけが行う。
 * バランス: 数字はシミュレーション(6人・数千ゲーム)で、育て方や札の強さがかたよらないように決めた
 */
(function(){
'use strict';
window.NomiGames = window.NomiGames || {};

const FONT = "-apple-system,BlinkMacSystemFont,'Hiragino Sans','Hiragino Kaku Gothic ProN','Noto Sans JP','Segoe UI',sans-serif";
const CFG = {
  BUILD_MS: 50000, CHARM_MS: 10000,   // スロットタイム / 札を選ぶラウンドの追加
  GRACE_MS: 3500,                     // 時間切れのあと、記録が届くのを待つ
  ALL_MS: 1200,                       // 全員の記録がそろってからバトルまで
  BT_MS: 3400,                        // バトルの前(VS の演出)
  CL_W: 3200, CL_GRACE: 900,          // ぶつかり合い: STOP を押せる時間 / 通信の遅れの分
  CL_ANIM: 2800,                      // 結果の演出(次のぶつかり合いまで)
  BE_MS: 7500,                        // 順位表
  DC_MS: 4500                         // 決勝の発表
};
const ROUNDS = [5, 8, 10];
const CH_AT = { 5: [2, 4], 8: [2, 4, 6], 10: [2, 5, 8] };   // 札を選ぶラウンド
const SPD = { norm: 11, ch: 4.6, bt: 7.5 };                // リールの速さ(コマ/秒)

// =====================================================================
//  エンジン(ホスト・各スマホ・CPU で同じものを使う)
// =====================================================================
// 属性: 0木 1火 2土 3金 4水(生む順)。5 = 7
const EL = ['木', '火', '土', '金', '水'];
const ECOL = ['#34c759', '#ff453a', '#ffb340', '#d9dde6', '#3d9bff'];
const EHEX = [0x34c759, 0xff453a, 0xffb340, 0xd9dde6, 0x3d9bff];
const GOLD = 0xffc53d;
const GEN = i => (i + 1) % 5;            // i が生む(つながりの次)
const KILL = i => (i + 2) % 5;           // i が強い相手
const WEAK = i => (i + 3) % 5;           // i に強い相手
const beats = (a, b) => b === KILL(a);
// リール: 7 が1つ + 5つの属性の並びを4回。どの属性も(7のそば以外は)4コマ以内に必ずある
const REEL_PAT = [[0, 1, 2, 3, 4], [0, 2, 4, 1, 3], [4, 3, 2, 1, 0]];
const REELS = REEL_PAT.map(p => [5].concat(p, p, p, p));
const RN = 21, SLIP = 4, SEVEN = 5;
const B = {
  start: 3, coins: 10,
  // 内部抽選(1万分率)。残りはバラバラ
  pJP: 250, pTri: 1050, pCombo: 900, pPair: 3600, jpSpins: 3,
  gJP: 6, gTri: 10, gCombo: 3, gPair: 4, gOdd: 1, gBara: 1,
  // バトル: ダメージ = D0 × (自分の合計 ÷ 2人の平均) × (1 + kappa × (出た属性の割合 − 0.2)) × 相性
  kappa: 1.0, D0: 18, HP: 100, adv: 2, dis: .5, maxK: 6, maxKF: 7,
  slipW: [50, 35, 15], BR: 20,
  win: 3, draw: 1
};
// 札の数字
const C = { fire: 1.6, water: .75, metal: .5, wood: .3, earth: 15, first: 1.6, last: 1.6, lastAt: .35, critP: .2, crit: 2, flow: 2, wall: 1.15, rebel: 1.3, sharp: 1.4, luck: 2, sevenG: 9, focus: 2, combo: 8 };
const CH = {
  fire:  { nm: '火の札', d: '火で攻めると ダメージ ×' + C.fire },
  water: { nm: '水の札', d: '水で攻めると、与えたダメージの' + Math.round(C.water * 100) + '%だけ HPが回復' },
  metal: { nm: '金の札', d: '金が出たときは、受けるダメージが半分' },
  wood:  { nm: '木の札', d: '木が出るたびに、そのバトルの間 ダメージ +' + Math.round(C.wood * 100) + '%(重なる)' },
  earth: { nm: '土の札', d: '土が出ると HP +' + C.earth },
  first: { nm: '先手の札', d: '1回目のぶつかり合いだけ ダメージ ×' + C.first },
  last:  { nm: '背水の札', d: 'HPが' + Math.round(C.lastAt * 100) + '%以下のとき ダメージ ×' + C.last },
  crit:  { nm: '会心の札', d: Math.round(C.critP * 100) + '%の確率で ダメージ ×' + C.crit },
  flow:  { nm: '流れの札', d: '前の回に出た属性の「次」(木→火→土→金→水→木)が出ると ダメージ ×' + C.flow },
  wall:  { nm: '守りの札', d: '最大HP +' + Math.round((C.wall - 1) * 100) + '%' },
  rebel: { nm: '逆転の札', d: '相性が不利でも半分にならず、ダメージ ×' + C.rebel },
  sharp: { nm: '鋭の札', d: '相性が有利なとき、ダメージがさらに ×' + C.sharp },
  luck:  { nm: '金運の札', d: '毎ラウンド コイン +' + C.luck + '(選んだラウンドから)' },
  seven: { nm: '7の札', d: '7のランプが2倍光りやすい。777 で全部 +' + C.sevenG },
  focus: { nm: '集中の札', d: 'トリプルの伸びが ×' + C.focus + '(+' + B.gTri * C.focus + ')' },
  combo: { nm: 'つながりの札', d: 'つながりの伸びが 3つとも +' + C.combo }
};
const CH_KEYS = ['fire', 'water', 'metal', 'wood', 'earth', 'first', 'last', 'crit', 'flow', 'wall', 'rebel', 'sharp', 'luck', 'seven', 'focus', 'combo'];

function mulberry(seed){ let t = seed >>> 0; return () => { t = (t + 0x6D2B79F5) >>> 0; let x = t; x = Math.imul(x ^ (x >>> 15), x | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; }
function hash(...a){ let h = 2166136261 >>> 0; a.forEach(v => { v = v >>> 0; for(let k = 0; k < 4; k++){ h ^= (v >>> (k * 8)) & 255; h = Math.imul(h, 16777619) >>> 0; } }); return h; }
const rngOf = (...a) => mulberry(hash(...a));
const has = (st, k) => st.ch.indexOf(k) >= 0;
const T = lv => lv.reduce((a, b) => a + b, 0);

function newSt(){ return { lv: [B.start, B.start, B.start, B.start, B.start], co: 0, jp: 0, ch: [] }; }
// レバーを引いたとき: この回の役を決める(ねらう属性は抽選に関係しない)
function plan(st, seed, r, k, tgt){
  if(st.jp > 0) return { mode: 'ch', tgt, lit: 0 };
  const R = rngOf(seed, r, k, 11);
  const x = Math.floor(R() * 10000), jp = B.pJP * (has(st, 'seven') ? 2 : 1);
  let f = 'bara';
  if(x < jp) f = 'jp';
  else if(x < jp + B.pTri) f = 'tri';
  else if(x < jp + B.pTri + B.pCombo) f = 'combo';
  else if(x < jp + B.pTri + B.pCombo + B.pPair) f = 'pair';
  if(f === 'jp'){ st.jp = B.jpSpins; return { mode: 'ch', tgt, lit: 1 }; }
  return { mode: 'reg', f, tgt, odd: Math.floor(R() * 3) };
}
const at = (i, p, s) => REELS[i][(p + s) % RN];
// リール i を止める。p: 押したときに次にまん中へ来るコマ / syms: 先に止めたリールの図柄。すべるコマ数を返す
function stopReel(pl, i, p, syms){
  const want = sym => { for(let s = 0; s <= SLIP; s++) if(at(i, p, s) === sym) return s; return -1; };
  const elems = ok => { for(let s = 0; s <= SLIP; s++){ const v = at(i, p, s); if(v < 5 && ok(v)) return s; } for(let s = 0; s <= SLIP; s++) if(at(i, p, s) < 5) return s; return 0; };
  let s = -1;
  if(pl.mode === 'ch'){ s = want(SEVEN); return s >= 0 ? s : elems(() => true); }
  const X = pl.tgt;
  if(pl.f === 'tri'){ s = want(X); return s >= 0 ? s : elems(v => v !== X); }
  if(pl.f === 'combo'){ s = want((X + 4 + i) % 5); return s >= 0 ? s : elems(v => syms.indexOf(v) < 0); }
  if(pl.f === 'pair'){
    if(i === pl.odd) return elems(v => v !== X);
    s = want(X);
    if(s >= 0) return s;
    // 届かない → このリールをはずれにして、まだ止めていないリールでペアを作る
    if(pl.odd > i) pl.odd = i;
    return elems(v => v !== X);
  }
  // バラバラ: 3つとも別の属性で、つながりの並びにもならない
  return elems(v => syms.indexOf(v) < 0 && !(i === 2 && syms[1] === GEN(syms[0]) && v === GEN(syms[1])));
}
// 止まった3つの図柄から、伸びを決める
function judge(st, syms){
  const g = [0, 0, 0, 0, 0];
  let kind = 'bara';
  if(syms.every(v => v === SEVEN)){ kind = 'jp'; for(let e = 0; e < 5; e++) g[e] += has(st, 'seven') ? C.sevenG : B.gJP; }
  else if(syms[0] < 5 && syms[0] === syms[1] && syms[1] === syms[2]){ kind = 'tri'; g[syms[0]] += B.gTri * (has(st, 'focus') ? C.focus : 1); }
  else if(syms.every(v => v < 5) && syms[1] === GEN(syms[0]) && syms[2] === GEN(syms[1])){ kind = 'combo'; syms.forEach(v => { g[v] += has(st, 'combo') ? C.combo : B.gCombo; }); }
  else{
    const c = [0, 0, 0, 0, 0]; syms.forEach(v => { if(v < 5) c[v]++; });
    const pe = c.indexOf(2);
    if(pe >= 0){ kind = 'pair'; g[pe] += B.gPair; c.forEach((n, e) => { if(n === 1) g[e] += B.gOdd; }); }
    else syms.forEach(v => { if(v < 5) g[v] += B.gBara; });
  }
  return { kind, g };
}
function finishSpin(st, pl, syms){
  const j = judge(st, syms);
  for(let e = 0; e < 5; e++) st.lv[e] += j.g[e];
  if(pl.mode === 'ch'){ if(j.kind === 'jp') st.jp = 0; else st.jp = Math.max(0, st.jp - 1); }
  return j;
}
function spinOnce(st, seed, r, k, tgt, ps){
  const pl = plan(st, seed, r, k, tgt), syms = [];
  for(let i = 0; i < 3; i++){ const s = stopReel(pl, i, ps[i], syms); syms.push(at(i, ps[i], s)); }
  const j = finishSpin(st, pl, syms);
  return { pl, syms, kind: j.kind, g: j.g };
}
// 札: そのラウンドの候補3つ(種で決まるので、ホストと同じものが出る)
function offerOf(st, seed, r){
  const R = rngOf(seed, r, 77), a = CH_KEYS.filter(k => !has(st, k));
  for(let i = a.length - 1; i > 0; i--){ const j = Math.floor(R() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
  return a.slice(0, 3);
}
function pickCharm(st, key){ if(!CH[key] || has(st, key) || st.ch.length >= 3) return; st.ch.push(key); if(key === 'luck') st.co += C.luck; }
function roundCoins(st){ st.co += B.coins + (has(st, 'luck') ? C.luck : 0); }
// 記録(札の番号・[ねらった属性, 止めた位置×3]の列)から、同じ計算をやり直す
function replay(st, seed, r, offer, c, sp, onSpin){
  if(offer && offer.length) pickCharm(st, offer[Number.isInteger(c) && c >= 0 && c < offer.length ? c : 0]);
  let k = 0;
  for(let n = 0; n < sp.length && st.co > 0; n++){
    const s = sp[n]; st.co--;
    const o = spinOnce(st, seed, r, k++, s[0], [s[1], s[2], s[3]]);
    if(onSpin) onSpin(o);
  }
  return k;
}

// ---------------- バトル ----------------
// バトルリール(20マス): どの属性も1マス + 残り15マスを属性の割合で分ける。同じ属性はなるべく散らす
function battleReel(lv){
  const t = Math.max(1, T(lv)), cnt = [1, 1, 1, 1, 1], rest = B.BR - 5;
  const raw = lv.map(v => v / t * rest), fl = raw.map(Math.floor);
  const left = rest - fl.reduce((a, b) => a + b, 0);
  const ord = [0, 1, 2, 3, 4].sort((a, b) => (raw[b] - fl[b]) - (raw[a] - fl[a]) || lv[b] - lv[a] || a - b);
  for(let i = 0; i < left; i++) fl[ord[i]]++;
  for(let e = 0; e < 5; e++) cnt[e] += fl[e];
  const items = [];
  for(let e = 0; e < 5; e++) for(let k = 0; k < cnt[e]; k++) items.push({ p: (k + .5) / cnt[e] + e * .013, e });
  items.sort((a, b) => a.p - b.p);
  return items.map(x => x.e);
}
const power = (lv, e, avg) => { const t = Math.max(1, T(lv)); return B.D0 * (t / avg) * (1 + B.kappa * (lv[e] / t - .2)); };
const hpMax = ch => Math.round(B.HP * (ch.indexOf('wall') >= 0 ? C.wall : 1));
function fighter(lv, ch){ const mx = hpMax(ch); return { lv: lv.slice(), ch: ch.slice(), mx, hp: mx, prev: -1, wood: 0, reel: battleReel(lv) }; }
function slipOf(R){ let x = R() * 100, s = 0; while(s < B.slipW.length - 1 && (x -= B.slipW[s]) >= 0) s++; return s; }
// 起きたことの印(画面に出す)
const HF = { crit: 1, first: 2, last: 4, flow: 8, wood: 16, sharp: 32, rebel: 64, fire: 128, guard: 256, water: 512, earth: 1024 };
function hitOf(A, D, ea, ed, k, R){
  const hasA = x => A.ch.indexOf(x) >= 0;
  let f = 0, m = 1;
  if(beats(ea, ed)){ m = B.adv; if(hasA('sharp')){ m *= C.sharp; f |= HF.sharp; } }
  else if(beats(ed, ea)){ if(hasA('rebel')){ m = C.rebel; f |= HF.rebel; } else m = B.dis; }
  let p = power(A.lv, ea, Math.max(1, (T(A.lv) + T(D.lv)) / 2)) * m;
  if(hasA('fire') && ea === 1){ p *= C.fire; f |= HF.fire; }
  if(hasA('first') && k === 0){ p *= C.first; f |= HF.first; }
  if(hasA('last') && A.hp <= A.mx * C.lastAt){ p *= C.last; f |= HF.last; }
  if(hasA('flow') && A.prev >= 0 && ea === GEN(A.prev)){ p *= C.flow; f |= HF.flow; }
  if(hasA('wood') && A.wood > 0){ p *= 1 + C.wood * A.wood; f |= HF.wood; }
  if(hasA('crit') && R() < C.critP){ p *= C.crit; f |= HF.crit; }
  let g = 0;
  if(D.ch.indexOf('metal') >= 0 && ed === 3){ p *= C.metal; g = HF.guard; }
  return { d: Math.max(1, Math.round(p)), f, g };
}
// 1回のぶつかり合い(同時にダメージ)
function clash(A, Bf, ea, eb, k, R){
  const ha = hitOf(A, Bf, ea, eb, k, R), hb = hitOf(Bf, A, eb, ea, k, R);
  let fa = ha.f | hb.g, fb = hb.f | ha.g;
  A.hp -= hb.d; Bf.hp -= ha.d;
  if(A.ch.indexOf('water') >= 0 && ea === 4){ A.hp += Math.round(ha.d * C.water); fa |= HF.water; }
  if(Bf.ch.indexOf('water') >= 0 && eb === 4){ Bf.hp += Math.round(hb.d * C.water); fb |= HF.water; }
  if(A.ch.indexOf('earth') >= 0 && ea === 2){ A.hp += C.earth; fa |= HF.earth; }
  if(Bf.ch.indexOf('earth') >= 0 && eb === 2){ Bf.hp += C.earth; fb |= HF.earth; }
  A.hp = Math.min(A.mx, A.hp); Bf.hp = Math.min(Bf.mx, Bf.hp);
  if(ea === 0) A.wood++;
  if(eb === 0) Bf.wood++;
  A.prev = ea; Bf.prev = eb;
  return { da: ha.d, db: hb.d, fa, fb };
}
// 1 = A の勝ち / -1 = B の勝ち / 0 = 引き分け
function result(A, Bf){
  if(A.hp <= 0 || Bf.hp <= 0){ if(A.hp === Bf.hp) return 0; return A.hp > Bf.hp ? 1 : -1; }
  const a = A.hp / A.mx, b = Bf.hp / Bf.mx; if(Math.abs(a - b) < 1e-9) return 0; return a > b ? 1 : -1;
}
const ENG = { EL, ECOL, GEN, KILL, WEAK, beats, REELS, RN, SLIP, SEVEN, B, C, CH, CH_KEYS, rngOf, newSt, plan, stopReel, judge, finishSpin, spinOnce, offerOf, pickCharm, roundCoins, replay, T, battleReel, power, hpMax, fighter, slipOf, hitOf, clash, result, HF };

// =====================================================================
//  見た目の部品
// =====================================================================
const elx = (tag, cls, txt) => { const d = document.createElement(tag); if(cls) d.className = cls; if(txt !== undefined && txt !== null) d.textContent = txt; return d; };
const mod = (a, n) => ((a % n) + n) % n;
const isInt = (v, a, b) => Number.isInteger(v) && v >= a && v <= b;
const okLv = v => Array.isArray(v) && v.length === 5 && v.every(x => isInt(x, 0, 99999));
const okCh = v => Array.isArray(v) && v.length <= 3 && v.every(x => isInt(x, 0, CH_KEYS.length - 1)) && new Set(v).size === v.length;
const chIdx = ch => ch.map(k => CH_KEYS.indexOf(k)).filter(i => i >= 0);
const pc = x => String(Math.round(x) / 100);
function rr(c, x, y, w, h, r){ c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
const easeBack = p => { const c1 = .9, c3 = c1 + 1; return 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2); };
const easeOut = p => 1 - Math.pow(1 - p, 3);

// 図柄(属性は色つきの丸、7 は赤い数字)
function drawSym(c, cx, cy, sh, v, dim){
  c.globalAlpha = dim ? .35 : 1;
  if(v === SEVEN){
    c.font = '900 ' + Math.round(sh * .86) + 'px ' + FONT;
    c.lineJoin = 'round'; c.lineWidth = Math.max(3, sh * .1); c.strokeStyle = '#ffc53d'; c.strokeText('7', cx, cy + sh * .05);
    c.fillStyle = '#ff2d55'; c.fillText('7', cx, cy + sh * .05);
  }else{
    const r = sh * .36;
    c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.fillStyle = ECOL[v]; c.fill();
    c.lineWidth = 2; c.strokeStyle = 'rgba(255,255,255,.5)'; c.stroke();
    c.fillStyle = v === 2 || v === 3 ? '#191306' : '#fff';
    c.font = '900 ' + Math.round(r * 1.12) + 'px ' + FONT;
    c.fillText(EL[v], cx, cy + r * .07);
  }
  c.globalAlpha = 1;
}
// リール1本。pos: まん中にいるコマの位置(小数。増えると図柄が下へ流れる)
function drawReel(c, x, y, w, h, strip, pos, sh, hi){
  const N = strip.length, cy = y + h / 2, base = Math.floor(pos);
  c.save();
  rr(c, x, y, w, h, 10); c.clip();
  c.fillStyle = '#1c1b23'; c.fillRect(x, y, w, h);
  c.fillStyle = 'rgba(255,255,255,.04)'; c.fillRect(x, cy - sh / 2, w, sh);
  if(hi){ c.fillStyle = hi; c.fillRect(x, cy - sh / 2, w, sh); }
  c.textAlign = 'center'; c.textBaseline = 'middle';
  for(let j = base - 2; j <= base + 3; j++){
    const yy = cy + (pos - j) * sh;
    if(yy < y - sh || yy > y + h + sh) continue;
    drawSym(c, x + w / 2, yy, sh, strip[mod(j, N)]);
  }
  const g = c.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, 'rgba(0,0,0,.8)'); g.addColorStop(.3, 'rgba(0,0,0,0)'); g.addColorStop(.7, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.8)');
  c.fillStyle = g; c.fillRect(x, y, w, h);
  c.restore();
  rr(c, x + .5, y + .5, w - 1, h - 1, 10); c.lineWidth = 1; c.strokeStyle = 'rgba(255,255,255,.14)'; c.stroke();
}
// リールの動き
function rSpin(rl, v, now){ rl.mode = 'spin'; rl.v = v; rl.t0 = now; rl.p0 = rl.pos; rl.cb = null; }
function rEase(rl, to, dur, now, cb, back){ rl.mode = 'ease'; rl.a = rl.pos; rl.b = to; rl.t0 = now; rl.dur = Math.max(60, dur); rl.cb = cb || null; rl.back = back !== false; }
function rStep(rl, now){
  if(rl.mode === 'spin') rl.pos = rl.p0 + rl.v * (now - rl.t0) / 1000;
  else if(rl.mode === 'ease'){
    const p = Math.min(1, (now - rl.t0) / rl.dur);
    rl.pos = rl.a + (rl.b - rl.a) * (rl.back ? easeBack(p) : easeOut(p));
    if(p >= 1){ rl.pos = rl.b; rl.mode = 'stop'; const cb = rl.cb; rl.cb = null; if(cb) cb(); }
  }
}
const newReel = () => ({ pos: Math.floor(Math.random() * 20), mode: 'stop', v: 0, t0: 0, p0: 0, a: 0, b: 0, dur: 1, cb: null, back: true });

// 属性の棒グラフ
function statsEl(lv, prev){
  const d = elx('div', 'sl-stats'), mx = Math.max(20, ...lv);
  lv.forEach((v, e) => {
    const up = !!(prev && v > prev[e]);
    const r = elx('div', 'sl-st' + (up ? ' up' : '')); r.style.setProperty('--ec', ECOL[e]);
    r.appendChild(elx('b', '', EL[e]));
    const bar = elx('span', 'sl-bar'), i = elx('i'); i.style.width = Math.max(2, Math.round(v / mx * 100)) + '%'; bar.appendChild(i); r.appendChild(bar);
    r.appendChild(elx('em', '', String(v) + (up ? ' +' + (v - prev[e]) : '')));
    d.appendChild(r);
  });
  d.appendChild(elx('div', 'sl-tot', '合計 ' + T(lv)));
  return d;
}
// 小さな数字の並び(木12 火45 …)
function miniEl(lv){ const d = elx('div', 'sl-mini'); lv.forEach((v, e) => { const s = elx('span', '', EL[e] + v); s.style.color = ECOL[e]; d.appendChild(s); }); return d; }
function chipsEl(keys){ const d = elx('div', 'sl-chs'); keys.forEach(k => { if(CH[k]) d.appendChild(elx('span', 'sl-ch', CH[k].nm)); }); return d; }
const topOf = lv => lv.indexOf(Math.max(...lv));

// 相性の図(五行)。外まわり = 生む順(つながり)、星形の赤い矢印 = 強い
function wuxingSvg(){
  const NS = 'http://www.w3.org/2000/svg';
  const mk = (tag, at) => { const e = document.createElementNS(NS, tag); Object.keys(at).forEach(k => e.setAttribute(k, at[k])); return e; };
  const svg = mk('svg', { viewBox: '0 0 240 224', class: 'sl-wx' });
  const cx = 120, cy = 116, R = 84, nr = 21;
  const pt = i => { const a = -Math.PI / 2 + i * 2 * Math.PI / 5; return [cx + R * Math.cos(a), cy + R * Math.sin(a)]; };
  const arrow = (i, j, col, w) => {
    const [x1, y1] = pt(i), [x2, y2] = pt(j), dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L;
    const sx = x1 + ux * (nr + 3), sy = y1 + uy * (nr + 3), ex = x2 - ux * (nr + 5), ey = y2 - uy * (nr + 5);
    svg.appendChild(mk('line', { x1: sx, y1: sy, x2: ex - ux * 6, y2: ey - uy * 6, stroke: col, 'stroke-width': w, 'stroke-linecap': 'round' }));
    const px = -uy, py = ux;
    svg.appendChild(mk('polygon', { points: [ex, ey, ex - ux * 10 + px * 5, ey - uy * 10 + py * 5, ex - ux * 10 - px * 5, ey - uy * 10 - py * 5].map(v => v.toFixed(1)).join(' '), fill: col }));
  };
  for(let i = 0; i < 5; i++) arrow(i, GEN(i), 'rgba(255,255,255,.35)', 2);
  for(let i = 0; i < 5; i++) arrow(i, KILL(i), '#ff6b5e', 2.4);
  for(let i = 0; i < 5; i++){
    const [x, y] = pt(i);
    svg.appendChild(mk('circle', { cx: x, cy: y, r: nr, fill: ECOL[i], stroke: 'rgba(255,255,255,.6)', 'stroke-width': 2 }));
    const t = mk('text', { x, y: y + 7, 'text-anchor': 'middle', 'font-size': 20, 'font-weight': 900, fill: i === 2 || i === 3 ? '#191306' : '#ffffff' });
    t.textContent = EL[i]; svg.appendChild(t);
  }
  return svg;
}

function showCatalog(){
  const box = document.getElementById('a-cat'); if(!box) return;
  box.textContent = '';
  const head = elx('div', 'cat-h');
  head.appendChild(elx('b', '', 'JACKPOT のルールと札'));
  const x = elx('button', 'cat-x', '閉じる'); x.onclick = () => { box.classList.remove('on'); document.body.classList.remove('catopen'); }; head.appendChild(x);
  box.appendChild(head);
  const body = elx('div', 'cat-b');
  const sec = (t, note) => { body.appendChild(elx('div', 'eyebrow', t)); if(note) body.appendChild(elx('p', 'cat-note', note)); };
  const rows = list => { const b = elx('div', 'cat-sec'); list.forEach(([a, t]) => { const r = elx('div', 'cat-row'); r.appendChild(elx('b', '', a)); r.appendChild(elx('span', '', t)); b.appendChild(r); }); body.appendChild(b); };
  sec('相性', '木は土に・土は水に・水は火に・火は金に・金は木に強い(赤い矢印)。バトルで有利な相性ならダメージ ×' + B.adv + '、不利なら ×' + B.dis);
  body.appendChild(wuxingSvg());
  body.appendChild(elx('p', 'cat-note', '外まわりの白い矢印は「生む順」(木→火→土→金→水→木)。スロットの「つながり」の役になる'));
  sec('スロット', '毎ラウンド コイン' + B.coins + '枚(使い残しは次のラウンドへ。最後のラウンドの残りは消える)。ねらう属性を選んでスピンし、STOP を3回押す。どの役が出るかは内部の抽選(運)で決まり、リールが最大' + SLIP + 'コマすべって、ねらった属性をそろえてくれる');
  const bara = 10000 - B.pJP - B.pTri - B.pCombo - B.pPair;
  rows([
    ['トリプル(約' + pc(B.pTri) + '%)', '同じ属性が3つ。その属性 +' + B.gTri],
    ['つながり(約' + pc(B.pCombo) + '%)', '左から生む順に3つ(例: 木→火→土)。3つとも +' + B.gCombo + '。ねらった属性がまん中に来る'],
    ['ペア(約' + pc(B.pPair) + '%)', '同じ属性が2つ。その属性 +' + B.gPair + '、残りの1つ +' + B.gOdd],
    ['バラバラ(約' + pc(bara) + '%)', '3つとも +' + B.gBara],
    ['7のランプ(約' + pc(B.pJP) + '%)', 'ランプが光ると、そこから' + B.jpSpins + '回のチャンス(リールがゆっくりになる)。7 は自分で目押し(押してから' + SLIP + 'コマ先までは、すべって入る)。777 で全部の属性 +' + B.gJP + '。チャンス中は AUTO が使えない']
  ]);
  sec('バトル', 'スロットタイムが終わると、全員同時に1対1のバトル。相手は点数が近い人(なるべく同じ人とは当たらない)。人数が奇数のときは、だれか1人が「影」(ほかの人のコピー)と戦う');
  rows([
    ['バトルリール', B.BR + 'マス。どの属性も最低1マス。残りの' + (B.BR - 5) + 'マスを、属性の数値の割合で分ける(育てた属性ほど出やすい)'],
    ['STOP', 'おたがいに STOP を押す。押したところから 0〜2マスすべって止まる(0マス' + B.slipW[0] + '%・1マス' + B.slipW[1] + '%・2マス' + B.slipW[2] + '%)。押さないと、でたらめな位置で止まる'],
    ['ダメージ', '合計ステータスが相手より高いほど大きい。出た属性が自分の中で多いほど大きい。相性で ×' + B.adv + ' / ×' + B.dis + '(同じ属性どうしや、関係のない属性は ×1)'],
    ['決着', 'HPは' + B.HP + '。同時にダメージを与え合い、HPが0になるか、' + B.maxK + '回ぶつかったら終わり(そのときは残りHPの割合が多い方の勝ち)'],
    ['勝ち点', '勝ち' + B.win + '点・引き分け' + B.draw + '点・負け0点。同じ点なら、与えたダメージの合計が多い方が上'],
    ['決勝', '全ラウンドのあと、上位2人の決勝(' + B.maxKF + '回まで)を全員で見る。勝った方が優勝。最下位を決めるモードでは、下位2人の最下位決定戦(負けた方が最下位)。2人で遊ぶときは決勝なし']
  ]);
  sec('札', '札を選ぶラウンド(8ラウンドなら2・4・6、5ラウンドなら2・4、10ラウンドなら2・5・8)のはじめに、ランダムな3つから1つ選ぶ。最大3枚');
  rows(CH_KEYS.map(k => [CH[k].nm, CH[k].d]));
  box.appendChild(body);
  box.classList.add('on'); document.body.classList.add('catopen');
  body.scrollTop = 0;
}

window.NomiGames.slot = { id: 'slot', name: 'JACKPOT', _cfg: CFG, _eng: ENG, showCatalog, make(E){
  const $ = E.$, PF = E.fx, el = elx;
  const rndF = () => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] / 4294967296; };
  const rI = n => Math.floor(rndF() * n);
  let stopped = false;
  const timers = [];
  const later = (fn, ms) => { const t = setTimeout(fn, Math.max(0, ms)); timers.push(t); return t; };
  const arp = (fs, gap, len) => fs.forEach((f, i) => later(() => { if(!stopped) E.audio.beep(f, len || .09, .16); }, i * gap));

  // =====================================================================
  //  参加者側(表示)
  // =====================================================================
  let ph = 'wait', nR = 8, rNow = 0, rev = false, clockT = 0, raf = 0;
  const pub = new Map();       // id → { lv, ch, pts, dmg, w, d, l }
  const lastB = new Map();     // id → { lv, ch }(いちばん新しいバトルのときのステータス)
  let pairs = [];              // [[a, b, 影の元], ...]
  let my = null;               // スロットタイムの自分
  let tgt = 0, auto = false;
  let rdN = 0, rdOf = 0;
  const M = { reels: [newReel(), newReel(), newReel()], st: 'idle', pl: null, entry: null, syms: [], next: 0, res: null, lamp: 0, lampAt: 0, reach: 0, win: null, id: 0, prev: null };
  let BV = null;               // バトルの表示
  let SC = null, BC = null;    // キャンバスの大きさ

  function view(v){
    ['sl-build', 'sl-bt', 'sl-res'].forEach(id => { $(id).style.display = id === v ? 'flex' : 'none'; });
    $('s-slot').scrollTop = 0;
    PF.show(!stopped, { amb: v === 'sl-res' ? [0xffc53d, 0xffe08a, 0xffffff] : null });
    fit();
  }
  function sizeCv(cv, h){
    const dpr = Math.min(2, window.devicePixelRatio || 1), w = Math.max(220, Math.round(cv.clientWidth || 320));
    const W = Math.round(w * dpr), Hh = Math.round(h * dpr);
    if(cv.width !== W || cv.height !== Hh){ cv.width = W; cv.height = Hh; }
    cv.style.height = h + 'px';
    return { c: cv.getContext('2d'), w, h, dpr };
  }
  function fit(){
    if(stopped) return;
    SC = sizeCv($('sl-cv'), 200); BC = sizeCv($('sl-bcv'), 150);
    kick();
  }
  function kick(){ if(!raf && !stopped) raf = requestAnimationFrame(frame); }
  function frame(){
    raf = 0;
    if(stopped) return;
    const now = performance.now();
    let busy = false;
    if(ph === 'build'){
      M.reels.forEach(rl => { rStep(rl, now); if(rl.mode !== 'stop') busy = true; });
      if(M.lamp || (M.win && now - M.win.t0 < 1600)) busy = true;
      drawSlot(now);
    }else if(ph === 'battle' && BV){
      BV.rl.forEach(rl => { rStep(rl, now); if(rl.mode !== 'stop') busy = true; });
      if(BV.hi && now - BV.hi.t0 < 1800) busy = true;
      const left = BV.can ? Math.max(0, BV.wEnd - now) : 0;
      $('sl-bbar').firstElementChild.style.transform = 'scaleX(' + (BV.w ? Math.min(1, left / BV.w) : 0) + ')';
      if(BV.can && left <= 0){ BV.can = false; updStop(); }
      if(BV.can) busy = true;
      drawBattle(now);
    }
    if(busy) kick();
  }
  function fmt(ms){ const s = Math.max(0, Math.ceil(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
  function clock(){
    if(stopped || ph !== 'build' || !my) return;
    const rem = my.end - performance.now(), full = my.full || 1;
    $('sl-time').textContent = fmt(rem);
    $('sl-time').classList.toggle('hot', rem < 10000);
    $('sl-tbar').firstElementChild.style.transform = 'scaleX(' + Math.max(0, Math.min(1, rem / full)) + ')';
    $('sl-tbar').classList.toggle('hot', rem < 10000);
    if(rem <= 0 && !my.sent) endMyBuild();
  }

  function onBegin(){
    stopped = false; ph = 'wait'; my = null; BV = null; pairs = []; pub.clear(); lastB.clear(); rNow = 0; auto = false; tgt = 0;
    M.st = 'idle'; M.lamp = 0; M.win = null; M.res = null; M.prev = null;
    $('sl-top').textContent = 'JACKPOT — スロットバトル';
    $('sl-msg').textContent = '準備中…'; $('sl-opp').textContent = ''; $('sl-me').textContent = ''; $('sl-pick').textContent = ''; $('sl-pick').classList.remove('on');
    $('sl-time').textContent = '--:--'; $('sl-coin').textContent = '0'; $('sl-rd').textContent = '-';
    buildTargets();
    view('sl-build');
    E.show('s-slot');
    PF.load();
    clearInterval(clockT); clockT = setInterval(clock, 200);
    window.addEventListener('resize', fit);
    bind(true);
    fit();
  }

  // ---------------- スロットタイム ----------------
  function buildTargets(){
    const box = $('sl-tg'); box.textContent = '';
    EL.forEach((t, e) => {
      const b = el('button'); b.type = 'button'; b.style.setProperty('--ec', ECOL[e]);
      b.appendChild(el('b', '', t)); b.appendChild(el('small', '', EL[KILL(e)] + 'に強い'));
      b.onclick = () => { tgt = e; try{ localStorage.setItem('slot-tgt', String(e)); }catch(x){} updButtons(); hint(); };
      box.appendChild(b);
    });
    try{ const v = parseInt(localStorage.getItem('slot-tgt') || '0', 10); if(isInt(v, 0, 4)) tgt = v; }catch(x){}
  }
  function hint(){
    const h = $('sl-hint');
    if(my && my.st.jp > 0){ h.textContent = 'チャンス中は 7 をねらう(ねらう属性は関係なし)'; return; }
    h.textContent = EL[tgt] + ' をねらう: ' + EL[tgt] + 'は' + EL[KILL(tgt)] + 'に強く、' + EL[WEAK(tgt)] + 'に弱い。つながりなら ' + EL[(tgt + 4) % 5] + '→' + EL[tgt] + '→' + EL[GEN(tgt)];
  }
  function onRb(m){
    if(!isInt(m.r, 1, 10) || !ROUNDS.includes(m.R) || m.r > m.R || !isInt(m.rem, 0, 200000) || !Array.isArray(m.ps) || !Array.isArray(m.pr)) return;
    if(m.r < rNow) return;
    nR = m.R; rNow = m.r; rev = m.rv === 1;
    pub.clear();
    m.ps.slice(0, 8).forEach(x => {
      if(!Array.isArray(x) || x.length !== 11) return;
      const [id, seed, lv, ch, pts, dmg, w, d, l, co, jp] = x;
      if(!isInt(id, 0, 999) || !isInt(seed, 1, 4294967295) || !okLv(lv) || !okCh(ch) || !isInt(pts, 0, 99) || !isInt(dmg, 0, 999999) || !isInt(w, 0, 10) || !isInt(d, 0, 10) || !isInt(l, 0, 10) || !isInt(co, 0, 9999) || !isInt(jp, 0, B.jpSpins)) return;
      pub.set(id, { id, seed, lv: lv.slice(), ch: ch.map(i => CH_KEYS[i]), pts, dmg, w, d, l, co, jp });
    });
    pairs = m.pr.filter(x => Array.isArray(x) && x.length === 3 && isInt(x[0], 0, 999) && (isInt(x[1], 0, 999) || x[1] === -1) && (x[2] === -1 || isInt(x[2], 0, 999))).slice(0, 8).map(x => x.slice());
    const me = pub.get(E.myId);
    rdN = 0; rdOf = pub.size;
    ph = 'build'; auto = false; M.st = 'idle'; M.res = null; M.win = null; M.id++;
    if(me){
      const st = { lv: me.lv.slice(), co: me.co, jp: me.jp, ch: me.ch.slice() };
      my = { r: m.r, seed: me.seed, st, k: 0, log: [], sent: false, pick: -1, offer: m.cr === 1 && st.ch.length < 3 ? offerOf(st, me.seed, m.r) : null, end: performance.now() + m.rem, full: m.rem };
      M.prev = st.lv.slice();
    }else my = null;
    M.lamp = my && my.st.jp > 0 ? 1 : 0; M.lampAt = performance.now();
    $('sl-top').textContent = 'JACKPOT — 第' + m.r + 'ラウンド / ' + nR;
    $('sl-rd').textContent = m.r + '/' + nR;
    renderOpp(); renderMe(); renderPick(); updButtons(); hint();
    $('sl-msg').textContent = !my ? 'このゲームは見るだけ' : my.offer ? '札を1つ選んでからスピン!' : m.r === 1 ? 'ねらう属性を選んで SPIN!' : 'スロットタイム!';
    $('sl-msg').style.color = '';
    view('sl-build');
    clock();
    E.audio.beep(660, .07, .14); later(() => E.audio.beep(990, .1, .14), 70);
  }
  function oppOf(id){
    const p = pairs.find(x => x[0] === id || x[1] === id); if(!p) return null;
    if(p[0] === id) return p[1] === -1 ? { id: p[2], ghost: true } : { id: p[1], ghost: false };
    return { id: p[0], ghost: false };
  }
  function renderOpp(){
    const box = $('sl-opp'); box.textContent = '';
    const o = oppOf(E.myId); if(!o) return;
    const p = pub.get(o.id); if(!p) return;
    const h = el('div', 'sl-oh');
    h.appendChild(el('small', '', '次の相手'));
    h.appendChild(el('b', '', o.ghost ? E.nameOf(o.id) + 'の影' : E.nameOf(o.id)));
    h.appendChild(el('em', '', p.pts + '点'));
    box.appendChild(h);
    box.appendChild(miniEl(p.lv));
    if(p.ch.length) box.appendChild(chipsEl(p.ch));
    const t = topOf(p.lv), flat = p.lv.every(v => v === p.lv[0]);
    box.appendChild(el('div', 'sl-on', flat ? 'まだ全員同じステータス。好きな属性を育てよう' : (o.ghost ? '影' : E.nameOf(o.id)) + ' は ' + EL[t] + ' が多い → ' + EL[t] + 'に強いのは ' + EL[WEAK(t)] + (o.ghost ? '(影は' + E.nameOf(o.id) + 'と同じステータス)' : '')));
  }
  function renderMe(flash){
    const box = $('sl-me'); box.textContent = '';
    if(!my){ const p = pub.get(E.myId); if(p) box.appendChild(statsEl(p.lv)); return; }
    box.appendChild(statsEl(my.st.lv, flash ? M.prev : null));
    if(my.st.ch.length){
      const l = el('div', 'sl-chl');
      my.st.ch.forEach(k => { const r = el('div', 'sl-chr'); r.appendChild(el('b', '', CH[k].nm)); r.appendChild(el('span', '', CH[k].d)); l.appendChild(r); });
      box.appendChild(l);
    }
    const p = pub.get(E.myId);
    if(p && rNow > 1) box.appendChild(el('div', 'sl-rec', 'いまの成績: ' + p.pts + '点(' + p.w + '勝' + p.d + '分' + p.l + '敗)'));
  }
  function renderPick(){
    const box = $('sl-pick'); box.textContent = '';
    const on = !!(my && my.offer && my.pick < 0 && !my.sent);
    box.classList.toggle('on', on);
    $('sl-play').style.display = on ? 'none' : '';
    if(!on) return;
    box.appendChild(el('div', 'sl-pk-h', '札を1つ選ぶ(最大3枚。このあとずっと効く)'));
    my.offer.forEach((k, i) => {
      const b = el('button', 'sl-card'); b.type = 'button';
      b.appendChild(el('b', '', CH[k].nm)); b.appendChild(el('span', '', CH[k].d));
      b.onclick = () => choose(i);
      box.appendChild(b);
    });
  }
  function choose(i){
    if(!my || !my.offer || my.pick >= 0 || my.sent || !isInt(i, 0, my.offer.length - 1)) return;
    my.pick = i; pickCharm(my.st, my.offer[i]);
    E.vibrate(30);
    renderPick(); renderMe(); updButtons();
    $('sl-msg').textContent = CH[my.offer[i]].nm + ' を手に入れた!'; $('sl-msg').style.color = '#ffd77a';
    PF.pop($('sl-me'), { color: GOLD, power: 1.4, star: true });
  }
  function updButtons(){
    const go = $('sl-go'), au = $('sl-auto'), ok = $('sl-ok');
    const can = !!(ph === 'build' && my && !my.sent && (!my.offer || my.pick >= 0));
    $('sl-coin').textContent = my ? String(my.st.co) : '0';
    go.classList.toggle('stop', M.st === 'spin');
    if(!my || my.sent){ go.textContent = my && my.sent ? '準備OK' : '—'; go.disabled = true; }
    else if(M.st === 'spin'){ go.textContent = 'STOP ' + ['①', '②', '③'][M.next]; go.disabled = false; }
    else if(M.st === 'wait'){ go.textContent = '…'; go.disabled = true; }
    else if(my.st.co <= 0){ go.textContent = 'コインなし'; go.disabled = true; }
    else{ go.textContent = 'SPIN'; go.disabled = !can; }
    const ch = !!(my && my.st.jp > 0);
    au.disabled = !can || ch || my.st.co <= 0;
    au.classList.toggle('on', auto && !au.disabled);
    ok.disabled = !can || M.st !== 'idle';
    ok.textContent = my && !my.sent && my.st.co > 0 ? '準備OK(残りのコイン' + my.st.co + '枚は次のラウンドへ)' : '準備OK';
    ok.style.display = my && !my.sent ? '' : 'none';
    $('sl-tg').classList.toggle('dim', ch);
    $('sl-tg').querySelectorAll('button').forEach((b, e) => { b.classList.toggle('on', e === tgt); b.disabled = !can; });
    $('sl-wait').style.display = my && my.sent ? '' : 'none';
    $('sl-wait').textContent = my && my.sent ? '準備OK! ほかの人を待っています…' + (rdOf ? '(' + rdN + '/' + rdOf + '人)' : '') : '';
  }
  function canSpin(){ return !!(ph === 'build' && my && !my.sent && (!my.offer || my.pick >= 0) && my.st.co > 0 && M.st === 'idle'); }
  function spin(){
    if(!canSpin()) return;
    const now = performance.now();
    my.st.co--;
    M.prev = my.st.lv.slice();
    const pl = plan(my.st, my.seed, my.r, my.k, tgt);
    M.pl = pl; M.entry = [tgt, 0, 0, 0]; my.log.push(M.entry); M.syms = []; M.next = 0; M.st = 'spin'; M.win = null; M.id++; M.reach = 0;
    const v = pl.mode === 'ch' ? SPD.ch : SPD.norm;
    M.reels.forEach(rl => rSpin(rl, v, now));
    $('sl-msg').style.color = '';
    if(pl.lit){
      M.lamp = 1; M.lampAt = now;
      if(auto){ auto = false; }
      $('sl-msg').textContent = 'ランプが光った! 7 をねらえ!(チャンス' + my.st.jp + '回)'; $('sl-msg').style.color = '#ffc53d';
      arp([700, 860, 1020, 1180, 1340, 1500], 45, .05); E.vibrate([0, 60, 40, 120]);
      PF.slam('CHANCE!', { color: GOLD, size: 50, el: $('sl-cv') });
    }else if(pl.mode === 'ch'){ M.lamp = 1; $('sl-msg').textContent = 'チャンス! 7 をねらえ(あと' + my.st.jp + '回)'; $('sl-msg').style.color = '#ffc53d'; }
    else $('sl-msg').textContent = '';
    E.audio.beep(300, .06, .14);
    updButtons(); hint(); kick();
    if(auto && pl.mode !== 'ch'){
      const id = M.id;
      let t = 0;
      [0, 1, 2].forEach(() => { t += 280 + rndF() * 160; later(() => { if(!stopped && auto && M.id === id && M.st === 'spin') stopNext(); }, t); });
    }
  }
  // 次のリールを止める(左から順)
  function stopNext(silent){
    if(M.st !== 'spin' || !my) return;
    const i = M.next, rl = M.reels[i], now = performance.now();
    rStep(rl, now);
    const pu = Math.ceil(rl.pos - 1e-6), p = mod(pu, RN);
    const s = stopReel(M.pl, i, p, M.syms);
    M.entry[1 + i] = p; M.syms.push(at(i, p, s));
    rEase(rl, pu + s, 110 + (pu + s - rl.pos) * (M.pl.mode === 'ch' ? 150 : 75), now, () => reelDone(i));
    M.next++;
    if(!silent){ E.audio.beep(560 + i * 110, .05, .14); E.vibrate(12); }
    if(M.next === 3){
      M.st = 'wait';
      M.res = finishSpin(my.st, M.pl, M.syms);
      my.k++;
    }
    updButtons(); kick();
  }
  function reelDone(i){
    if(stopped) return;
    // リーチ: 2つ目まで 7 がそろって、3つ目がまだ回っている
    if(i === 1 && M.syms[0] === SEVEN && M.syms[1] === SEVEN && M.reels[2].mode === 'spin'){ M.reach = 1; E.audio.beep(988, .12, .18); later(() => E.audio.beep(1175, .14, .18), 150); E.vibrate([0, 40, 40, 40]); $('sl-msg').textContent = 'リーチ!'; }
    if(M.st === 'wait' && M.res && M.reels.every(r => r.mode === 'stop')){ const j = M.res; M.res = null; M.st = 'idle'; showSpin(j); }
  }
  function showSpin(j){
    const syms = M.syms, g = j.g, msg = $('sl-msg'), now = performance.now();
    let col = '', txt = '';
    if(j.kind === 'jp'){
      txt = '777 JACKPOT!! 全部 +' + g[0]; col = '#ffc53d';
      M.lamp = 0; M.win = { t0: now, rgb: '255,197,61', a: .45 };
      PF.slam('JACKPOT!!', { color: GOLD, size: 58 }); later(() => PF.confetti(160), 250);
      arp([523, 659, 784, 1047, 784, 1047, 1319], 95, .12); later(() => E.audio.boom(.3), 80);
      E.vibrate([80, 60, 80, 60, 300]);
    }else if(j.kind === 'tri'){
      const e = syms[0]; txt = 'トリプル! ' + EL[e] + ' +' + g[e]; col = ECOL[e];
      M.win = { t0: now, rgb: '255,255,255', a: .22 };
      PF.slam('トリプル!', { color: EHEX[e], size: 46, el: $('sl-cv'), n: 30 });
      arp([784, 988, 1319], 80); E.vibrate([0, 40, 30, 80]);
    }else if(j.kind === 'combo'){
      txt = 'つながり! ' + syms.map(v => EL[v]).join('→') + ' 3つとも +' + g[syms[0]]; col = '#8fe3ff';
      M.win = { t0: now, rgb: '100,210,255', a: .25 };
      PF.slam('つながり!', { color: 0x64d2ff, size: 44, el: $('sl-cv'), n: 26 });
      arp([659, 784, 988, 1319], 70); E.vibrate([0, 30, 30, 60]);
    }else if(j.kind === 'pair'){
      const parts = []; g.forEach((v, e) => { if(v > 0) parts.push(EL[e] + ' +' + v); });
      const pe = g.indexOf(Math.max(...g));
      txt = 'ペア ' + parts.join('・'); col = ECOL[pe];
      PF.pop($('sl-cv'), { color: EHEX[pe], power: .9 });
      arp([880, 1175], 70);
    }else{
      const parts = []; g.forEach((v, e) => { if(v > 0) parts.push(EL[e]); });
      txt = parts.length ? 'バラバラ ' + parts.join('・') + ' +' + B.gBara : 'はずれ…';
      E.audio.beep(520, .06, .1);
    }
    if(M.pl && M.pl.mode === 'ch' && j.kind !== 'jp'){
      if(my.st.jp > 0){ txt += '(チャンス あと' + my.st.jp + '回)'; col = '#ffc53d'; }
      else{ txt += '(チャンス終了…)'; M.lamp = 0; }
    }
    msg.textContent = txt; msg.style.color = col;
    msg.classList.remove('pop'); void msg.offsetWidth; msg.classList.add('pop');
    renderMe(true); updButtons(); hint(); kick();
    if(my.st.co <= 0){ if(!my.sent) later(() => { if(ph === 'build' && my && !my.sent && M.st === 'idle'){ $('sl-msg').textContent = 'コインを使いきった!'; endMyBuild(); } }, 1300); }
    else if(auto && my.st.jp <= 0) later(() => { if(auto && !stopped) spin(); }, 650);
  }
  function setAuto(on){
    auto = !!on && !!my && !my.sent && my.st.jp <= 0 && my.st.co > 0;
    updButtons();
    if(auto && M.st === 'idle') later(spin, 200);
  }
  // 自分のスロットタイムを終えて、記録をホストに送る
  function endMyBuild(){
    if(!my || my.sent) return;
    while(M.st === 'spin') stopNext(true);     // 回っている途中なら、いまの位置で止める
    if(M.st === 'wait' && M.res){ const j = M.res; M.res = null; M.st = 'idle'; finishLate(j); }
    if(my.offer && my.pick < 0){ my.pick = 0; pickCharm(my.st, my.offer[0]); renderPick(); }
    my.sent = true; auto = false;
    E.send({ t: 'log', r: my.r, c: my.pick, sp: my.log.map(x => x.slice()) }, true);
    renderMe(); updButtons();
  }
  function finishLate(j){ if(j.kind === 'jp') M.lamp = 0; }
  function onRd(m){
    if(!isInt(m.r, 1, 10) || m.r !== rNow || !isInt(m.n, 0, 8) || !isInt(m.of, 1, 8)) return;
    rdN = m.n; rdOf = m.of; updButtons();
  }
  function pressMain(e){
    if(e){ e.preventDefault(); }
    if(stopped || ph !== 'build') return;
    E.audio.init();
    if(M.st === 'spin'){ if(auto){ auto = false; } stopNext(); }
    else if(M.st === 'idle') spin();
  }
  function drawSlot(now){
    if(!SC) return;
    const { c, w: W, h: Hh, dpr } = SC;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, W, Hh);
    rr(c, 1, 1, W - 2, Hh - 2, 16); c.fillStyle = '#121016'; c.fill(); c.lineWidth = 1.5; c.strokeStyle = 'rgba(255,197,61,.35)'; c.stroke();
    // ランプ
    const lw = Math.min(210, W * .62), lh = 26, lx = (W - lw) / 2, ly = 9;
    const lit = M.lamp > 0, fast = M.reach && M.st !== 'idle';
    const blink = lit && ((now - M.lampAt < 1500 || fast) ? Math.floor((now - M.lampAt) / (fast ? 70 : 110)) % 2 === 0 : true);
    rr(c, lx, ly, lw, lh, 13);
    if(blink){ c.shadowColor = '#ffc53d'; c.shadowBlur = 22; c.fillStyle = '#ffc53d'; } else c.fillStyle = '#2a2416';
    c.fill(); c.shadowBlur = 0;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = '900 12px ' + FONT; c.fillStyle = blink ? '#2a1700' : '#6b5a33';
    c.fillText('★ JACKPOT CHANCE ★', W / 2, ly + lh / 2 + 1);
    // リール
    const top = 44, sh = 50, rh = sh * 3, pad = 12, gap = 8, rw = (W - pad * 2 - gap * 2) / 3;
    const hiA = M.win ? Math.max(0, 1 - (now - M.win.t0) / 1600) : 0;
    const hiC = hiA > 0 ? 'rgba(' + M.win.rgb + ',' + (M.win.a * hiA).toFixed(3) + ')' : '';
    for(let i = 0; i < 3; i++) drawReel(c, pad + i * (rw + gap), top, rw, rh, REELS[i], M.reels[i].pos, sh, hiC);
    // まん中のライン
    const cy = top + rh / 2;
    c.fillStyle = '#ffc53d';
    c.beginPath(); c.moveTo(2, cy - 7); c.lineTo(10, cy); c.lineTo(2, cy + 7); c.closePath(); c.fill();
    c.beginPath(); c.moveTo(W - 2, cy - 7); c.lineTo(W - 10, cy); c.lineTo(W - 2, cy + 7); c.closePath(); c.fill();
  }

  // ---------------- バトル ----------------
  function fName(f, side){ const id = side ? f.b : f.a; return id === -1 ? E.nameOf(f.gs) + 'の影' : E.nameOf(id); }
  function onBt(m){
    if(!isInt(m.r, 1, 10) || !isInt(m.dc, 0, 2) || !isInt(m.mk, 1, 9) || !Array.isArray(m.f) || !m.f.length) return;
    const fights = [];
    for(const x of m.f.slice(0, 4)){
      if(!Array.isArray(x) || x.length !== 9) return;
      const [a, la, ca, ma, b, lb, cb, mb, gs] = x;
      if(!isInt(a, 0, 999) || !okLv(la) || !okCh(ca) || !isInt(ma, 1, 999) || !(isInt(b, 0, 999) || b === -1) || !okLv(lb) || !okCh(cb) || !isInt(mb, 1, 999) || !(gs === -1 || isInt(gs, 0, 999))) return;
      const mkF = (id, lv, ch, mx) => ({ id, lv: lv.slice(), ch: ch.map(i => CH_KEYS[i]), mx, hp: mx, reel: battleReel(lv) });
      fights.push({ a, b, gs, F: [mkF(a, la, ca, ma), mkF(b, lb, cb, mb)], done: false });
    }
    fights.forEach(f => f.F.forEach(F => { if(F.id >= 0) lastB.set(F.id, { lv: F.lv.slice(), ch: F.ch.slice() }); }));
    if(ph === 'build' && my && !my.sent) endMyBuild();
    let fi = fights.findIndex(f => f.a === E.myId || f.b === E.myId);
    const me = fi >= 0;
    if(fi < 0) fi = 0;
    const side = me && fights[fi].b === E.myId ? 1 : 0;
    BV = { r: m.r, dc: m.dc, mk: m.mk, fights, fi, side, me, k: -1, can: false, pressed: false, pu: 0, w: CFG.CL_W, wEnd: 0, rl: [newReel(), newReel()], hi: null, over: false, log: [] };
    ph = 'battle'; auto = false;
    const f = fights[fi];
    $('sl-bh').textContent = '';
    $('sl-bh').appendChild(el('b', '', m.dc === 1 ? '決勝' : m.dc === 2 ? '最下位決定戦' : '第' + m.r + 'ラウンド バトル'));
    $('sl-bh').appendChild(el('span', 'sl-kc', ''));
    renderFighters(true);
    $('sl-cx').textContent = '';
    $('sl-bnote').textContent = me ? 'リールが回ったら STOP!(出やすい属性の かたまりをねらおう)' : 'みんなで見守ろう';
    $('sl-stop').style.display = me ? '' : 'none';
    updStop();
    view('sl-bt');
    later(() => PF.intro(fName(f, side), fName(f, 1 - side)), 120);
    E.audio.beep(440, .08, .16); later(() => E.audio.beep(660, .12, .16), 140);
    kick();
  }
  function fEl(i){ return $(i ? 'sl-fb' : 'sl-fa'); }
  function renderFighters(full){
    const f = BV.fights[BV.fi];
    [0, 1].forEach(i => {
      const sd = i ? 1 - BV.side : BV.side, F = f.F[sd], box = fEl(i);
      if(full){
        box.textContent = '';
        box.classList.toggle('me', F.id === E.myId);
        box.appendChild(el('div', 'sl-fn', fName(f, sd) + (F.id === E.myId ? '(あなた)' : '')));
        const hp = el('div', 'sl-hp'); hp.appendChild(el('i')); hp.appendChild(el('b')); box.appendChild(hp);
        box.appendChild(miniEl(F.lv));
        if(F.ch.length) box.appendChild(chipsEl(F.ch));
      }
      const hp = box.querySelector('.sl-hp'), r = Math.max(0, F.hp) / F.mx;
      hp.firstElementChild.style.transform = 'scaleX(' + Math.max(0, Math.min(1, r)) + ')';
      hp.classList.toggle('low', r <= .35);
      hp.lastElementChild.textContent = 'HP ' + Math.max(0, F.hp) + ' / ' + F.mx;
    });
  }
  function updStop(){
    const b = $('sl-stop'); if(!BV) return;
    b.disabled = !BV.can;
    b.textContent = BV.pressed ? 'STOP!' : BV.can ? 'STOP' : BV.over ? '決着' : '…';
    b.classList.toggle('done', BV.pressed);
  }
  function onCl(m){
    if(!BV || m.r !== BV.r || m.k !== 0 || !isInt(m.w, 500, 10000)) return;
    BV.w = m.w; startClash(0);
  }
  function startClash(k){
    if(stopped || !BV || BV.over || k <= BV.k || k >= BV.mk) return;
    const f = BV.fights[BV.fi], now = performance.now();
    BV.k = k; BV.pressed = false;
    BV.rl.forEach(rl => { rl.pos = mod(rl.pos, B.BR) + Math.floor(rndF() * B.BR); rSpin(rl, SPD.bt * (.94 + rndF() * .12), now); });
    BV.can = BV.me && !f.done;
    BV.wEnd = now + BV.w - 250;
    BV.hi = null;
    const kc = $('sl-bh').querySelector('.sl-kc'); if(kc) kc.textContent = (k + 1) + ' / ' + BV.mk + ' 回目';
    $('sl-cx').textContent = '';
    updStop();
    E.audio.beep(520, .05, .12);
    kick();
  }
  function pressStop(e){
    if(e) e.preventDefault();
    if(stopped || !BV || !BV.can || BV.pressed) return;
    E.audio.init();
    const now = performance.now(), rl = BV.rl[0];
    rStep(rl, now);
    const pu = Math.ceil(rl.pos - 1e-6), p = mod(pu, B.BR);
    BV.pressed = true; BV.can = false; BV.pu = pu;
    E.send({ t: 'stop', r: BV.r, k: BV.k, p }, true);
    rEase(rl, pu, 170, now, null, false);
    E.audio.beep(760, .05, .16); E.vibrate(20);
    updStop(); kick();
  }
  function okX(x){ return Array.isArray(x) && x.length === 10 && isInt(x[0], 0, B.BR - 1) && isInt(x[1], 0, B.BR - 1) && isInt(x[2], 0, 4) && isInt(x[3], 0, 4) && isInt(x[4], 0, 99999) && isInt(x[5], 0, 99999) && isInt(x[6], -99999, 9999) && isInt(x[7], -99999, 9999) && isInt(x[8], 0, 4095) && isInt(x[9], 0, 4095); }
  function onCr(m){
    if(!BV || m.r !== BV.r || !isInt(m.k, 0, 9) || m.k < BV.k || !Array.isArray(m.x) || m.x.length !== BV.fights.length || !isInt(m.nx, 0, 20000)) return;
    if(isInt(m.w, 500, 10000)) BV.w = m.w;
    if(m.k > BV.k){ BV.k = m.k; }          // 始まりの合図が届いていなかった
    BV.can = false;
    const now = performance.now();
    m.x.forEach((x, i) => {
      const f = BV.fights[i]; if(f.done || !okX(x)) return;
      const prev = [f.F[0].hp, f.F[1].hp];
      f.F[0].hp = x[6]; f.F[1].hp = x[7];
      if(x[6] <= 0 || x[7] <= 0 || m.k + 1 >= BV.mk) f.done = true;
      if(i === BV.fi) showClash(f, x, prev, m.k, now);
    });
    updStop();
    const f = BV.fights[BV.fi];
    if(m.nx > 0 && !f.done) later(() => startClash(m.k + 1), m.nx);
    kick();
  }
  // 自分の見ている対戦: リールを止めてから、ぶつかり合いを見せる
  function showClash(f, x, prev, k, now){
    const sd = [BV.side, 1 - BV.side];
    const land = [x[sd[0]], x[sd[1]]];
    BV.rl.forEach((rl, i) => {
      rStep(rl, now);
      const L = land[i];
      if(i === 0 && BV.pressed){
        const s = mod(L - BV.pu, B.BR);          // すべったコマ数(ふつうは0〜2)
        rEase(rl, BV.pu + s, Math.min(1200, 320 + s * 170), now, null, true);
      }else{
        const base = Math.ceil(rl.pos) + 3;
        rEase(rl, base + mod(L - base, B.BR), 720 + rndF() * 200, now, null, true);
      }
    });
    later(() => clashFx(f, x, prev, k), 980);
  }
  function clashFx(f, x, prev, k){
    if(stopped || !BV || BV.fights[BV.fi] !== f) return;
    const sd = [BV.side, 1 - BV.side];
    const e = [x[2 + sd[0]], x[2 + sd[1]]], dmg = [x[4 + sd[0]], x[4 + sd[1]]], fl = [x[8 + sd[0]], x[8 + sd[1]]];
    const hpB = [prev[sd[0]], prev[sd[1]]], hpA = [x[6 + sd[0]], x[6 + sd[1]]];
    const F = [f.F[sd[0]], f.F[sd[1]]];
    // 相性の表示
    const cx = $('sl-cx'); cx.textContent = '';
    const row = el('div', 'sl-cxr');
    [0, 1].forEach(i => {
      const o = 1 - i, adv = beats(e[i], e[o]), dis = beats(e[o], e[i]);
      const s = el('span', 'sl-ce' + (adv ? ' adv' : dis ? ' dis' : ''));
      const b = el('b', '', EL[e[i]]); b.style.background = ECOL[e[i]]; b.style.color = e[i] === 2 || e[i] === 3 ? '#191306' : '#fff';
      s.appendChild(b);
      s.appendChild(el('small', '', adv ? '有利 ×' + B.adv : dis ? (fl[i] & HF.rebel ? '逆転 ×' + C.rebel : '不利 ×' + B.dis) : '×1'));
      row.appendChild(s);
      if(i === 0) row.appendChild(el('i', '', '⚔'));
    });
    cx.appendChild(row);
    const tags = el('div', 'sl-tags');
    [0, 1].forEach(i => {
      const t = [], v = fl[i];
      if(v & HF.crit) t.push('会心!');
      if(v & HF.first) t.push('先手');
      if(v & HF.last) t.push('背水');
      if(v & HF.flow) t.push('流れ');
      if(v & HF.wood) t.push('木の札');
      if(v & HF.sharp) t.push('鋭');
      if(v & HF.fire) t.push('火の札');
      if(v & HF.guard) t.push('金の守り');
      if(v & HF.water) t.push('水で回復');
      if(v & HF.earth) t.push('土で回復');
      t.forEach(s => { const c = el('span', 'sl-tag' + (i ? ' r' : ''), (i === 0 ? '◀ ' : '') + s + (i ? ' ▶' : '')); tags.appendChild(c); });
    });
    if(tags.childNodes.length) cx.appendChild(tags);
    // 当たりの光
    BV.hi = { t0: performance.now(), col: [e[0], e[1]] };
    // 攻撃の演出
    [0, 1].forEach(i => {
      const o = 1 - i;
      PF.attack(fEl(i), fEl(o), { color: EHEX[e[i]], crit: !!(fl[i] & HF.crit), ratio: Math.min(1, dmg[i] / Math.max(1, F[o].mx) * 2) });
    });
    later(() => {
      if(stopped || !BV) return;
      [0, 1].forEach(i => {
        const o = 1 - i;
        PF.num(fEl(o), '-' + dmg[i], fl[i] & HF.crit ? 'crit' : 'dmg');
        const heal = hpA[o] - (hpB[o] - dmg[i]);
        if(heal > 0) later(() => { PF.num(fEl(o), '+' + heal, 'heal'); PF.heal(fEl(o)); }, 380);
      });
      renderFighters(false);
      const big = Math.max(dmg[0], dmg[1]);
      E.audio.boom(Math.min(.55, .18 + big / 120));
      if(BV.me) E.vibrate(dmg[1] > dmg[0] ? [0, 60, 40, 60] : 30);
      const ko = [hpA[0] <= 0, hpA[1] <= 0];
      if(ko[0] || ko[1]){ later(() => { [0, 1].forEach(i => { if(ko[i]) PF.ko(fEl(i)); }); E.audio.boom(.8); }, 300); }
      if(f.done) later(() => fightOver(f), ko[0] || ko[1] ? 1300 : 700);
    }, 200);
  }
  function fightOver(f){
    if(stopped || !BV || BV.over) return;
    BV.over = true; BV.can = false; updStop();
    const res = result(f.F[0], f.F[1]);       // 1 = a の勝ち
    const myRes = BV.side ? -res : res;        // 左側(自分)から見て
    const note = $('sl-bnote');
    if(BV.me){
      note.textContent = myRes > 0 ? '勝ち! +' + B.win + '点' : myRes < 0 ? '負け…' : '引き分け +' + B.draw + '点';
      note.className = myRes > 0 ? 'win' : myRes < 0 ? 'lose' : '';
      if(myRes > 0){ PF.win(fEl(0), BV.dc ? 'WIN!' : 'WIN!', GOLD); arp([784, 988, 1175, 1568], 90, .12); E.vibrate([60, 40, 60, 40, 200]); }
      else if(myRes < 0){ E.audio.scare(.5); E.vibrate([0, 200]); }
      if(!BV.dc) later(() => { if(BV && BV.over && ph === 'battle') note.textContent += ' — ほかの対戦を待っています…'; }, 1600);
    }else{
      const w = res > 0 ? 0 : res < 0 ? 1 : -1;
      const wname = w < 0 ? '' : fName(f, w);
      note.textContent = w < 0 ? '引き分け!' : wname + ' の勝ち!';
      note.className = 'win';
      if(w >= 0){ const side = w === BV.side ? 0 : 1; PF.win(fEl(side), 'WIN!', GOLD); }
    }
  }
  function drawBattle(now){
    if(!BC || !BV) return;
    const { c, w: W, h: Hh, dpr } = BC;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, W, Hh);
    const f = BV.fights[BV.fi], sh = 46, rh = sh * 3, top = 2, rw = Math.min(130, W * .36);
    const xs = [W * .25 - rw / 2, W * .75 - rw / 2];
    const hiA = BV.hi ? Math.max(0, 1 - (now - BV.hi.t0) / 1800) : 0;
    [0, 1].forEach(i => {
      const F = f.F[i ? 1 - BV.side : BV.side];
      const col = hiA > 0 ? 'rgba(255,255,255,' + (.22 * hiA).toFixed(3) + ')' : '';
      drawReel(c, xs[i], top, rw, rh, F.reel, BV.rl[i].pos, sh, col);
      const cy = top + rh / 2;
      c.fillStyle = '#ffc53d';
      c.beginPath(); c.moveTo(xs[i] - 9, cy - 7); c.lineTo(xs[i] - 2, cy); c.lineTo(xs[i] - 9, cy + 7); c.closePath(); c.fill();
      c.beginPath(); c.moveTo(xs[i] + rw + 9, cy - 7); c.lineTo(xs[i] + rw + 2, cy); c.lineTo(xs[i] + rw + 9, cy + 7); c.closePath(); c.fill();
    });
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = '900 26px ' + FONT; c.fillStyle = 'rgba(255,255,255,.9)';
    c.fillText('VS', W / 2, top + rh / 2);
  }

  // ---------------- 順位表・決勝・結果 ----------------
  function okSt(x){ return Array.isArray(x) && x.length === 6 && isInt(x[0], 0, 999) && isInt(x[1], 0, 99) && isInt(x[2], 0, 999999) && isInt(x[3], 0, 10) && isInt(x[4], 0, 10) && isInt(x[5], 0, 10); }
  function onBe(m){
    if(!isInt(m.r, 1, 10) || !Array.isArray(m.st) || !Array.isArray(m.rs)) return;
    const st = m.st.filter(okSt).slice(0, 8);
    st.forEach(x => { const p = pub.get(x[0]); if(p){ p.pts = x[1]; p.dmg = x[2]; p.w = x[3]; p.d = x[4]; p.l = x[5]; } });
    const rs = m.rs.filter(x => Array.isArray(x) && x.length === 4 && isInt(x[0], 0, 999) && (isInt(x[1], 0, 999) || x[1] === -1) && isInt(x[2], -1, 1) && (x[3] === -1 || isInt(x[3], 0, 999))).slice(0, 4);
    ph = 'res';
    const box = $('sl-res'); box.textContent = '';
    box.appendChild(el('div', 'eyebrow', 'ROUND ' + m.r + ' / ' + nR));
    box.appendChild(el('div', 'sl-rt', '第' + m.r + 'ラウンドの結果'));
    // 自分の結果
    const mine = rs.find(x => x[0] === E.myId || x[1] === E.myId);
    if(mine){
      const side = mine[0] === E.myId ? 1 : -1, r = mine[2] * side;
      const opp = mine[0] === E.myId ? (mine[1] === -1 ? E.nameOf(mine[3]) + 'の影' : E.nameOf(mine[1])) : E.nameOf(mine[0]);
      const d = el('div', 'sl-my ' + (r > 0 ? 'win' : r < 0 ? 'lose' : ''), opp + ' に' + (r > 0 ? '勝ち!' : r < 0 ? '負け…' : '引き分け'));
      box.appendChild(d);
    }
    // ほかの対戦
    const bl = el('div', 'sl-bl');
    rs.forEach(x => {
      const a = E.nameOf(x[0]), b = x[1] === -1 ? E.nameOf(x[3]) + 'の影' : E.nameOf(x[1]);
      bl.appendChild(el('div', '', x[2] > 0 ? '○ ' + a + '  vs  ' + b + ' ●' : x[2] < 0 ? '● ' + a + '  vs  ' + b + ' ○' : '△ ' + a + '  vs  ' + b + ' △'));
    });
    box.appendChild(bl);
    box.appendChild(el('div', 'ilab', '順位表'));
    const rows = el('div', 'sl-rows');
    st.forEach((x, i) => {
      const r = el('div', 'sl-row' + (x[0] === E.myId ? ' me' : ''));
      r.appendChild(el('b', '', (i + 1) + '位'));
      const n = el('span', 'sl-rn', E.nameOf(x[0])); r.appendChild(n);
      r.appendChild(el('em', '', x[1] + '点'));
      r.appendChild(el('small', '', x[3] + '勝' + x[4] + '分' + x[5] + '敗・ダメージ' + x[2]));
      rows.appendChild(r);
      later(() => PF.rowIn(r, i === 0 ? 'win' : ''), 300 + i * 110);
    });
    box.appendChild(rows);
    const nx = m.nx === 1, nd = m.nd === 1;
    box.appendChild(el('div', 'sl-nx', nx ? 'まもなく 第' + (m.r + 1) + 'ラウンドのスロットタイム…' : nd ? (rev ? 'まもなく 最下位決定戦…' : 'まもなく 決勝…') : 'まもなく 最終結果…'));
    view('sl-res');
    if(mine){ const side = mine[0] === E.myId ? 1 : -1; if(mine[2] * side > 0) E.audio.beep(880, .08, .14); }
  }
  function onDc(m){
    if(!isInt(m.kind, 1, 2) || !isInt(m.a, 0, 999) || !isInt(m.b, 0, 999)) return;
    ph = 'res';
    const box = $('sl-res'); box.textContent = '';
    box.appendChild(el('div', 'eyebrow', m.kind === 1 ? 'FINAL' : 'LAST MATCH'));
    box.appendChild(el('div', 'sl-dct', m.kind === 1 ? '決勝' : '最下位決定戦'));
    const v = el('div', 'sl-dcv');
    v.appendChild(el('b', '', E.nameOf(m.a))); v.appendChild(el('i', '', 'VS')); v.appendChild(el('b', '', E.nameOf(m.b)));
    box.appendChild(v);
    const cards = el('div', 'sl-dcb');
    [m.a, m.b].forEach(id => {
      const q = lastB.get(id) || pub.get(id), c = el('div', id === E.myId ? 'me' : '');
      if(q){
        const p = pub.get(id);
        c.appendChild(el('small', '', EL[topOf(q.lv)] + '型・合計 ' + q.lv.reduce((a, b) => a + b, 0) + (p ? '・' + p.pts + '点' : '')));
        c.appendChild(miniEl(q.lv));
        if(q.ch.length) c.appendChild(chipsEl(q.ch));
      }
      cards.appendChild(c);
    });
    box.appendChild(cards);
    box.appendChild(el('div', 'sl-nx', m.kind === 1 ? '勝った方が優勝!(' + B.maxKF + '回まで)' : '負けた方が最下位…(' + B.maxKF + '回まで)'));
    const me = m.a === E.myId || m.b === E.myId;
    box.appendChild(el('div', 'sl-nx', me ? 'あなたの出番!リールが回ったら STOP' : 'みんなで見守ろう'));
    view('sl-res');
    later(() => PF.slam(m.kind === 1 ? '決勝' : '最下位決定戦', { color: m.kind === 1 ? GOLD : 0xff453a, size: 52 }), 200);
    if(m.kind === 1) arp([523, 659, 784, 1047], 120, .12); else E.audio.scare(.6);
  }
  function onFin(m){
    if(!Array.isArray(m.rk)) return;
    ph = 'fin'; cancelAnimationFrame(raf); raf = 0;
    const rk = m.rk.filter(x => Array.isArray(x) && x.length === 6 && isInt(x[0], 0, 999) && isInt(x[1], 0, 99) && isInt(x[2], 0, 10) && isInt(x[3], 0, 10) && isInt(x[4], 0, 10) && isInt(x[5], 0, 999999)).slice(0, 8);
    if(!rk.length) return;
    const n = rk.length, rv = m.rv === 1, Rn = ROUNDS.includes(m.R) ? m.R : nR;
    const lines = rk.map((x, i) => ({ a: (i + 1) + '位  ' + E.nameOf(x[0]), b: x[1] + '点  ' + x[2] + '勝' + x[3] + '分' + x[4] + '敗', cls: rv ? (i === n - 1 ? 'lose' : '') : (i === 0 ? 'win' : '') }));
    const top = rk[0][0], last = rk[n - 1][0];
    const dc = Array.isArray(m.dc) && m.dc.length === 3 && isInt(m.dc[0], 0, 999) && isInt(m.dc[1], 0, 999) && isInt(m.dc[2], -1, 1) ? m.dc : null;
    const st = [];
    if(Array.isArray(m.n7)){ const s = m.n7.filter(x => Array.isArray(x) && x.length === 2 && isInt(x[0], 0, 999) && isInt(x[1], 1, 99)).slice(0, 8).map(x => E.nameOf(x[0]) + ' ×' + x[1]); st.push('777: ' + (s.length ? s.join('・') : 'なし')); }
    if(Array.isArray(m.hi) && m.hi.length === 2 && isInt(m.hi[0], 0, 999) && isInt(m.hi[1], 1, 99999)) st.push('最大ダメージ: ' + E.nameOf(m.hi[0]) + ' ' + m.hi[1]);
    const reason = Rn + 'ラウンド' + (dc ? (rv ? ' + 最下位決定戦' : ' + 決勝') : '');
    if(rv){
      E.showResult({ title: 'JACKPOT', reason: reason + ' — 最下位決定', pen: last === E.myId ? 'あなたが最下位…' : E.nameOf(last) + ' が最下位!', lines, stats: st.join('   ') });
      buildsBox(rk, m.bs);
      E.audio.scare(); E.vibrate(last === E.myId ? [0, 200, 80, 400] : [0, 120]);
      PF.show(true); later(() => PF.doom($('r-pen')), 200);
      return;
    }
    E.showResult({ title: 'JACKPOT', reason, pen: top === E.myId ? 'あなたの優勝!' : E.nameOf(top) + ' の優勝!', lines, stats: st.join('   ') });
    buildsBox(rk, m.bs);
    if(top === E.myId) E.vibrate([80, 60, 80, 60, 300]);
    PF.show(true); later(() => { const r = $('r-lines').firstElementChild; PF.confetti(140); if(r) PF.rowIn(r, 'win'); PF.pop($('r-pen'), { color: GOLD, power: 2.5, star: true }); }, 200);
  }
  // 結果画面: みんなのステータスと札
  function buildsBox(rk, bs){
    const ok = x => Array.isArray(x) && x.length === 3 && isInt(x[0], 0, 999) && okLv(x[1]) && okCh(x[2]);
    const by = new Map((Array.isArray(bs) ? bs : []).filter(ok).slice(0, 8).map(x => [x[0], x]));
    const box = $('r-extra'); box.textContent = '';
    if(!by.size) return;
    box.appendChild(el('div', 'eyebrow rx-h', 'みんなのステータス'));
    const list = el('div', 'rx-list');
    rk.forEach((x, i) => {
      const c = by.get(x[0]); if(!c) return;
      const d = el('details', 'rx-p' + (x[0] === E.myId ? ' me' : ''));
      const s = el('summary');
      s.appendChild(el('span', 'rx-rk', (i + 1) + '位'));
      const nmEl = el('span', 'rx-nm', E.nameOf(x[0])); if(x[0] === E.myId) nmEl.appendChild(el('small', '', 'あなた')); s.appendChild(nmEl);
      const t = topOf(c[1]);
      const tag = el('span', 'rx-tag', EL[t] + '型 · 合計 ' + T(c[1])); s.appendChild(tag);
      s.appendChild(el('span', 'rx-chev', '›'));
      const b = el('div', 'rx-b');
      b.appendChild(statsEl(c[1]));
      if(c[2].length) b.appendChild(chipsEl(c[2].map(k => CH_KEYS[k])));
      d.appendChild(s); d.appendChild(b); list.appendChild(d);
    });
    box.appendChild(list);
  }

  function onMsg(m){
    if(stopped || !m || typeof m.t !== 'string') return;
    if(m.t === 'rb') onRb(m);
    else if(m.t === 'rd') onRd(m);
    else if(m.t === 'bt') onBt(m);
    else if(m.t === 'cl') onCl(m);
    else if(m.t === 'cr') onCr(m);
    else if(m.t === 'be') onBe(m);
    else if(m.t === 'dc') onDc(m);
    else if(m.t === 'fin') onFin(m);
  }
  const catBtn = () => showCatalog();
  const autoBtn = () => { E.audio.init(); setAuto(!auto); };
  const okBtn = () => { if(ph === 'build' && my && !my.sent && M.st === 'idle'){ $('sl-msg').textContent = ''; endMyBuild(); } };
  function bind(on){
    $('sl-go').onpointerdown = on ? pressMain : null;
    $('sl-go').oncontextmenu = on ? (e => e.preventDefault()) : null;
    $('sl-stop').onpointerdown = on ? pressStop : null;
    $('sl-stop').oncontextmenu = on ? (e => e.preventDefault()) : null;
    $('sl-auto').onclick = on ? autoBtn : null;
    $('sl-ok').onclick = on ? okBtn : null;
    $('sl-catbtn').onclick = on ? catBtn : null;
  }

  // =====================================================================
  //  ホスト(審判)
  // =====================================================================
  const H = { phase: 'idle', P: new Map(), R: 8, r: 0, rev: false, pairs: [], buildT: 0, clT: 0, F: [], k: -1, stops: new Map(), clAt: 0, w: CFG.CL_W, dc: 0, mk: B.maxK, hi: null };
  const readOn = (key, ok, d) => { try{ const b = document.querySelector('#l-slot button[data-' + key + '].on'); const v = b ? b.dataset[key] : null; return ok(v) ? v : d; }catch(e){ return d; } };
  const alive = () => Array.from(H.P.values()).filter(p => !p.left);
  const standings = () => alive().sort((a, b) => b.pts - a.pts || b.dmg - a.dmg || a.id - b.id);
  function hostStart(){
    stopHost();
    H.R = parseInt(readOn('r', v => ['5', '8', '10'].includes(v), '8'), 10);
    H.rev = readOn('v', v => v === 'top' || v === 'last', 'top') === 'last';
    H.P = new Map(); H.hi = null; H.dc = 0; H.phase = 'idle';
    E.players().slice(0, 8).forEach(p => { H.P.set(p.id, { id: p.id, seed: 1 + Math.floor(rndF() * 4294967294), st: newSt(), pts: 0, dmg: 0, w: 0, d: 0, l: 0, met: new Set(), bye: 0, log: false, left: false, n7: 0, offer: null }); });
    startRound(1);
  }
  const pubRow = p => [p.id, p.seed, p.st.lv.slice(), chIdx(p.st.ch), p.pts, p.dmg, p.w, p.d, p.l, p.st.co, p.st.jp];
  function startRound(r){
    if(stopped) return;
    const ps = alive();
    if(ps.length < 2){ finish(); return; }
    H.r = r; H.phase = 'build';
    const charm = (CH_AT[H.R] || []).includes(r);
    ps.forEach(p => { roundCoins(p.st); p.log = false; p.offer = charm && p.st.ch.length < 3 ? offerOf(p.st, p.seed, r) : null; });
    H.pairs = pairUp(r);
    const rem = CFG.BUILD_MS + (charm ? CFG.CHARM_MS : 0);
    E.hostBcast({ t: 'rb', r, R: H.R, rv: H.rev ? 1 : 0, rem, cr: charm ? 1 : 0, ps: ps.map(pubRow), pr: H.pairs.map(x => x.slice()) }, true);
    clearTimeout(H.buildT); H.buildT = later(endBuild, rem + CFG.GRACE_MS);
  }
  // 組み合わせ: 1ラウンド目はランダム、そのあとは点数の近い人(同じ人とはなるべく当たらない)
  function pairUp(r){
    let order = standings();
    if(r === 1){ for(let i = order.length - 1; i > 0; i--){ const j = rI(i + 1); const t = order[i]; order[i] = order[j]; order[j] = t; } }
    const left = order.slice(), out = [];
    let ghost = null;
    if(left.length % 2){
      // 影と戦う人: まだ影と戦った回数が少ない人の中で、一番下
      const mn = Math.min(...left.map(p => p.bye));
      let i = left.length - 1; while(i > 0 && left[i].bye !== mn) i--;
      const by = left.splice(i, 1)[0]; by.bye++;
      const others = alive().filter(p => p !== by);
      ghost = [by.id, -1, others[rI(others.length)].id];
    }
    while(left.length >= 2){
      const a = left.shift();
      let j = left.findIndex(b => !a.met.has(b.id)); if(j < 0) j = 0;
      const b = left.splice(j, 1)[0];
      a.met.add(b.id); b.met.add(a.id);
      out.push([a.id, b.id, -1]);
    }
    if(ghost) out.push(ghost);
    return out;
  }
  function hostOnMsg(id, m){
    if(!m || typeof m.t !== 'string') return;
    const p = H.P.get(id); if(!p || p.left) return;
    if(m.t === 'log') onLog(p, m);
    else if(m.t === 'stop') onStop(p, m);
  }
  function onLog(p, m){
    if(H.phase !== 'build' || m.r !== H.r || p.log || !Array.isArray(m.sp) || m.sp.length > 500) return;
    const sp = [];
    for(const s of m.sp){
      if(!Array.isArray(s) || s.length !== 4 || !isInt(s[0], 0, 4) || !isInt(s[1], 0, RN - 1) || !isInt(s[2], 0, RN - 1) || !isInt(s[3], 0, RN - 1)) break;
      sp.push(s);
    }
    replay(p.st, p.seed, H.r, p.offer, isInt(m.c, 0, 2) ? m.c : 0, sp, o => { if(o.kind === 'jp') p.n7++; });
    p.log = true;
    const al = alive();
    E.hostBcast({ t: 'rd', r: H.r, n: al.filter(x => x.log).length, of: al.length }, false);
    if(al.every(x => x.log)){ clearTimeout(H.buildT); H.buildT = later(endBuild, CFG.ALL_MS); }
  }
  // 記録が届かなかった人: ホストがでたらめに回す
  function autoPlay(p){
    const t = topOf(p.st.lv), sp = [];
    for(let n = 0; n < p.st.co + C.luck; n++) sp.push([t, rI(RN), rI(RN), rI(RN)]);
    replay(p.st, p.seed, H.r, p.offer, rI(3), sp, o => { if(o.kind === 'jp') p.n7++; });
    p.log = true;
  }
  function endBuild(){
    if(stopped || H.phase !== 'build') return;
    clearTimeout(H.buildT);
    alive().forEach(p => { if(!p.log) autoPlay(p); });
    startBattle(0, H.pairs);
  }
  function startBattle(dc, prs){
    H.phase = 'battle'; H.dc = dc; H.mk = dc ? B.maxKF : B.maxK; H.k = -1; H.w = CFG.CL_W; H.stops = new Map();
    H.F = prs.filter(x => H.P.has(x[0]) && H.P.has(x[1] === -1 ? x[2] : x[1])).map(([a, b, gs]) => {
      const pa = H.P.get(a), pb = H.P.get(b === -1 ? gs : b);
      return { a, b, gs, A: fighter(pa.st.lv, pa.st.ch), B: fighter(pb.st.lv, pb.st.ch), done: false, res: 0, dA: 0, dB: 0 };
    });
    if(!H.F.length){ if(dc) finish(); else endBattle(); return; }
    E.hostBcast({ t: 'bt', r: H.r, dc, mk: H.mk, f: H.F.map(f => [f.a, f.A.lv.slice(), chIdx(f.A.ch), f.A.mx, f.b, f.B.lv.slice(), chIdx(f.B.ch), f.B.mx, f.b === -1 ? f.gs : -1]) }, true);
    clearTimeout(H.clT); H.clT = later(() => openClash(0), CFG.BT_MS);
  }
  function openClash(k){
    if(stopped || H.phase !== 'battle') return;
    H.k = k; H.stops = new Map(); H.clAt = performance.now();
    if(k === 0) E.hostBcast({ t: 'cl', r: H.r, k: 0, w: H.w }, true);
    clearTimeout(H.clT); H.clT = later(resolve, H.w + CFG.CL_GRACE);
  }
  function onStop(p, m){
    if(H.phase !== 'battle' || m.r !== H.r || m.k !== H.k || !isInt(m.p, 0, B.BR - 1) || H.stops.has(p.id)) return;
    H.stops.set(p.id, m.p);
    // 続いている対戦の全員が押したら、すぐに結果を出す
    const need = [];
    H.F.forEach(f => { if(f.done) return; need.push(f.a); if(f.b !== -1) need.push(f.b); });
    if(need.every(id => H.stops.has(id) || !H.P.has(id) || H.P.get(id).left)){
      clearTimeout(H.clT); H.clT = later(resolve, Math.max(250, 700 - (performance.now() - H.clAt)));
    }
  }
  const pressOf = id => H.stops.has(id) ? H.stops.get(id) : rI(B.BR);
  function resolve(){
    if(stopped || H.phase !== 'battle') return;
    clearTimeout(H.clT);
    const k = H.k, x = [];
    H.F.forEach(f => {
      if(f.done){ x.push(0); return; }
      const pa = pressOf(f.a), pb = f.b === -1 ? rI(B.BR) : pressOf(f.b);
      const la = (pa + slipOf(rndF)) % B.BR, lb = (pb + slipOf(rndF)) % B.BR;
      const ea = f.A.reel[la], eb = f.B.reel[lb];
      const o = clash(f.A, f.B, ea, eb, k, rndF);
      f.dA += o.da; f.dB += o.db;
      if(!H.hi || o.da > H.hi[1]) H.hi = [f.a, o.da];
      if(f.b !== -1 && o.db > H.hi[1]) H.hi = [f.b, o.db];
      if(f.A.hp <= 0 || f.B.hp <= 0 || k + 1 >= H.mk){ f.done = true; f.res = result(f.A, f.B); }
      x.push([la, lb, ea, eb, o.da, o.db, f.A.hp, f.B.hp, o.fa, o.fb]);
    });
    const more = H.F.some(f => !f.done);
    E.hostBcast({ t: 'cr', r: H.r, k, x, nx: more ? CFG.CL_ANIM : 0, w: H.w }, true);
    if(more) H.clT = later(() => openClash(k + 1), CFG.CL_ANIM);
    else H.clT = later(endBattle, CFG.CL_ANIM + (H.dc ? 2600 : 900));
  }
  function deciderPair(){ const st = standings(); if(st.length < 3) return null; return H.rev ? [st[st.length - 2].id, st[st.length - 1].id] : [st[0].id, st[1].id]; }
  function endBattle(){
    if(stopped || H.phase !== 'battle') return;
    if(H.dc){ finish(); return; }
    H.phase = 'be';
    const rs = [];
    H.F.forEach(f => {
      const a = H.P.get(f.a), b = f.b === -1 ? null : H.P.get(f.b);
      a.dmg += f.dA; if(b) b.dmg += f.dB;
      if(f.res > 0){ a.pts += B.win; a.w++; if(b) b.l++; }
      else if(f.res < 0){ a.l++; if(b){ b.pts += B.win; b.w++; } }
      else{ a.pts += B.draw; a.d++; if(b){ b.pts += B.draw; b.d++; } }
      rs.push([f.a, f.b, f.res, f.b === -1 ? f.gs : -1]);
    });
    const next = H.r < H.R && alive().length >= 2;
    const nd = !next && !!deciderPair();
    E.hostBcast({ t: 'be', r: H.r, rs, st: standings().map(p => [p.id, p.pts, p.dmg, p.w, p.d, p.l]), nx: next ? 1 : 0, nd: nd ? 1 : 0 }, true);
    clearTimeout(H.clT);
    H.clT = later(() => { if(next) startRound(H.r + 1); else if(nd) startDecider(); else finish(); }, CFG.BE_MS);
  }
  function startDecider(){
    if(stopped) return;
    const pr = deciderPair(); if(!pr){ finish(); return; }
    H.phase = 'dc';
    E.hostBcast({ t: 'dc', kind: H.rev ? 2 : 1, a: pr[0], b: pr[1] }, true);
    clearTimeout(H.clT); H.clT = later(() => startBattle(H.rev ? 2 : 1, [[pr[0], pr[1], -1]]), CFG.DC_MS);
  }
  function finish(){
    if(stopped || H.phase === 'done') return;
    H.phase = 'done'; clearTimeout(H.clT); clearTimeout(H.buildT);
    const st = standings();
    let dcr = 0;
    if(H.dc && H.F.length){
      const f = H.F[0], ia = st.findIndex(p => p.id === f.a), ib = st.findIndex(p => p.id === f.b);
      if(ia >= 0 && ib >= 0){
        // 決勝(最下位決定戦)で勝った方を上に。引き分けなら順位表のまま
        const hi = Math.min(ia, ib), lo = Math.max(ia, ib), win = f.res > 0 ? f.a : f.res < 0 ? f.b : -1;
        if(win >= 0 && st[hi].id !== win){ const t = st[hi]; st[hi] = st[lo]; st[lo] = t; }
        dcr = [f.a, f.b, f.res];
      }
    }
    E.hostBcast({ t: 'fin', rv: H.rev ? 1 : 0, R: H.R, dc: dcr, rk: st.map(p => [p.id, p.pts, p.w, p.d, p.l, p.dmg]), bs: st.map(p => [p.id, p.st.lv.slice(), chIdx(p.st.ch)]), n7: st.filter(p => p.n7 > 0).map(p => [p.id, Math.min(99, p.n7)]), hi: H.hi ? H.hi.slice() : 0 }, true);
  }
  function hostOnLeave(id){
    const p = H.P.get(id); if(!p) return;
    p.left = true;
    if(H.phase === 'build'){ const al = alive(); if(al.length && al.every(x => x.log)){ clearTimeout(H.buildT); H.buildT = later(endBuild, CFG.ALL_MS); } }
    if(H.phase === 'battle'){
      const need = [];
      H.F.forEach(f => { if(f.done) return; need.push(f.a); if(f.b !== -1) need.push(f.b); });
      if(need.length && need.every(x => H.stops.has(x) || !H.P.has(x) || H.P.get(x).left)){ clearTimeout(H.clT); H.clT = later(resolve, 300); }
    }
  }
  function stopHost(){ clearTimeout(H.buildT); clearTimeout(H.clT); }
  function stop(){
    stopped = true; stopHost(); clearInterval(clockT); cancelAnimationFrame(raf); raf = 0; PF.show(false);
    timers.forEach(t => clearTimeout(t)); timers.length = 0;
    window.removeEventListener('resize', fit);
    bind(false);
  }
  return { onBegin, onMsg, hostStart, hostOnMsg, hostOnLeave, stop, _t: { H, M, get BV(){ return BV; }, get my(){ return my; } } };
} };
})();
