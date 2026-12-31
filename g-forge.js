/* FORGE — 何でも合体させて戦う、鍛冶屋(かじや)のバトル(ホストが審判)
 *
 * 流れ
 *  1. 全員がアイテムを7つ持ってスタート。順番に「自分の番」が回ってくる
 *  2. 自分の番のはじめに2つ拾う。合体は何回でもできる(どの2つでも必ず何かができる)
 *     そのあと「攻撃する」「食べる・食べさせる」「さがす(3つ拾う)」のどれか1つをして、番が終わる
 *  3. 攻撃された人は、アイテムを3つまで出して守れる
 *  4. 全員が1回ずつ動くごとに、ハプニングが1つ起きる
 *  5. HPが0になったら脱落。最後まで残った人の勝ち
 *
 * どのアイテムも「攻・守・癒」の3つの数字を持つ。合体は「1つ目 + 2つ目の60%」で、属性と性質は2つ目が優先。
 * だから順番を逆にすると、別の物になる。
 *
 * 公平さ: 手持ちはホストと本人のスマホだけが知っている。ほかの人には「何個持っているか」だけを送る。
 */
(function(){
'use strict';
window.NomiGames = window.NomiGames || {};

const CFG = {
  HAND: 7, MAX: 9, DRAW: 2, SEEK: 3, GUARDS: 3,
  MIX: .6, CAP: 60, TR_MAX: 3, LV_MAX: 3, POI_MAX: 6,
  HP: { 2: 46, 3: 36, 4: 30, 5: 27, 6: 25, 7: 23, 8: 22 },
  HOT_R: 7, HOTS: [0, 3, 5, 7, 10], HOT_D: 3,             // 炉の熱: HOTS の中からホストが選んだ周(0=なし。はじめは HOT_R)から、周のはじめに全員がダメージ(1周ごとに3ずつ増える)
  TURN_MS: 45000, DEF_MS: 20000, HAP_MS: 3600, SHOW_MS: 3400, FIRST_MS: 2600
};

// ---------------- 属性: 火 → 氷 → 雷 → 火 の順に強い ----------------
const EL = ['', '火', '氷', '雷'], EL_IC = ['', '🔥', '❄️', '⚡'];
const beats = (a, b) => a > 0 && b > 0 && (a % 3) + 1 === b;     // a が b に強い

// ---------------- 性質(Lv1〜3。同じ性質を合体させると Lv が上がる) ----------------
const TR = {
  poi: { nm: '毒', ic: '☠️', w: '攻・癒', d: l => 'ダメージを与えると(または食べさせると)、相手に毒 ' + 2 * l + '。毒の人は自分の番のはじめに毒の数だけダメージを受け、毒は1ずつへる(最大' + CFG.POI_MAX + ')' },
  drn: { nm: '吸血', ic: '🩸', w: '攻', d: l => '与えたダメージの ' + 30 * l + '% だけ自分のHPが回復' },
  prc: { nm: '貫通', ic: '🎯', w: '攻', d: l => '相手の守りを ' + 30 * l + '% 無視する' },
  aoe: { nm: '全体', ic: '🌐', w: '攻', d: l => '自分以外の全員を同時に攻撃。ただし威力は ' + (60 + 10 * l) + '%' },
  bst: { nm: '爆発', ic: '💥', w: '攻', d: l => '威力 +' + 6 * l + '。かわりに自分も ' + 2 * l + ' ダメージ' },
  stl: { nm: 'ぬすむ', ic: '🫳', w: '攻', d: l => 'ダメージを与えると、相手の持ち物をランダムに ' + l + 'つ うばう' },
  brk: { nm: 'こわす', ic: '🔩', w: '攻', d: l => 'ダメージを与えると、相手の持ち物をランダムに ' + l + 'つ こわす' },
  crs: { nm: '呪い', ic: '🕯️', w: '攻・癒', d: l => 'ダメージを与えると(または食べさせると)、相手が次に受けるダメージ +' + 4 * l },
  stk: { nm: 'ネバネバ', ic: '🕸️', w: '攻・癒', d: () => 'ダメージを与えると(または食べさせると)、相手は次の番に合体できない(Lvは関係なし)' },
  par: { nm: '受け流し', ic: '💨', w: '守', d: l => '守るとき ' + [60, 80, 100][l - 1] + '% で、残ったダメージをほかのだれか(攻撃した人もふくむ)にそのまま流す' },
  ref: { nm: 'はね返し', ic: '🪞', w: '守', d: l => '守って防いだ分の ' + 35 * l + '% を、攻撃した人に返す' },
  thn: { nm: 'トゲ', ic: '📌', w: '守', d: l => '守りに使うと、攻撃した人に ' + 3 * l + ' ダメージ' },
  gmb: { nm: '運まかせ', ic: '🎲', w: '全部', d: l => '使うたびに数字が ' + [0, .3, .6][l - 1] + '〜' + [2.2, 2.4, 2.6][l - 1] + '倍 に変わる' },
  ret: { nm: 'もどる', ic: '🔁', w: '全部', d: l => '使ったあと ' + 30 * l + '% で手持ちにもどってくる' },
  lck: { nm: '幸運', ic: '🍀', w: '全部', d: l => '使うと、アイテムを ' + l + 'つ 拾う' },
  cln: { nm: '清め', ic: '✨', w: '癒', d: () => '食べると、毒・呪い・ネバネバが全部消える(Lvは関係なし)' },
  hvy: { nm: '重い', ic: '🪨', w: '全部', d: l => '数字は大きいが、使うと次の自分の番に拾える数が ' + l + 'つ へる' }
};
const TK = Object.keys(TR);

// ---------------- アイテム: [絵, 名前, 2つ目にしたときの呼び名, 攻, 守, 癒, 属性, 性質] ----------------
const ITEMS = [
  // 武器
  ['🗡️', '見習いの剣', '切れる', 8, 3, 0, 0, ''], ['⚔️', '岩切りの大剣', 'まっぷたつの', 15, 4, 0, 0, 'hvy'],
  ['🔱', 'ねじれ槍', 'つらぬく', 7, 2, 0, 0, 'prc'], ['🪓', '木こりのオノ', 'ぶった切る', 10, 1, 0, 0, ''],
  ['🏹', 'かんな弓', '矢を放つ', 7, 1, 0, 0, 'prc'], ['🔨', '鍛冶ハンマー', 'たたきのめす', 9, 2, 0, 0, ''],
  ['⛓️', 'くさり鎌', 'からみつく', 6, 3, 0, 0, 'stk'], ['🪃', 'もどり刃', 'もどってくる', 6, 1, 0, 0, 'ret'],
  ['🔪', '研ぎすぎた包丁', 'スパッと切れる', 9, 0, 0, 0, ''], ['💣', 'まるいバクダン', '爆発する', 8, 0, 0, 0, 'bst'],
  ['🎆', '花火の筒', 'はじける', 8, 0, 0, 1, 'aoe'], ['⛏️', 'ツルハシ', '掘りぬく', 7, 2, 0, 0, 'brk'],
  ['🪝', 'つり針', 'ひっかける', 5, 1, 0, 0, 'stl'], ['🎲', '鉄のサイコロ', '運まかせの', 7, 5, 4, 0, 'gmb'],
  // 守り
  ['🛡️', '樽ぶたの盾', 'がんこな', 1, 9, 0, 0, ''], ['🪖', '鉄かぶと', '石頭の', 3, 7, 0, 0, ''],
  ['🍳', '鉄なべ', 'こげつく', 5, 6, 0, 1, ''], ['☂️', '骨太の雨がさ', '受け流す', 2, 4, 0, 0, 'par'],
  ['🪞', '手かがみ', 'はね返す', 1, 6, 0, 0, 'ref'], ['🌵', 'サボテン', 'トゲだらけの', 3, 5, 0, 0, 'thn'],
  ['🧱', '耐火レンガ', 'ぶ厚い', 5, 8, 0, 0, ''], ['🥾', '作業ぐつ', 'ふみつける', 4, 6, 0, 0, ''],
  ['🧣', '毛糸のマフラー', 'あったかい', 0, 5, 4, 1, ''], ['🐢', 'カメのこうら', 'のろまな', 2, 13, 0, 0, 'hvy'],
  ['🚪', '工房のとびら', 'しめ出す', 2, 10, 0, 0, ''], ['🔒', '南京錠', '鍵つきの', 3, 7, 0, 0, ''],
  ['🎈', 'ふうせん', 'ふわふわ浮く', 0, 3, 1, 0, 'par'], ['🧼', 'せっけん', 'つるつるの', 1, 3, 3, 0, 'cln'],
  // 食べ物・薬
  ['🍞', '丸パン', 'ふかふかの', 1, 2, 8, 0, ''], ['🍖', '骨つき肉', 'スタミナ満点の', 3, 1, 10, 0, ''],
  ['🌿', '薬草', '体にやさしい', 0, 1, 7, 0, 'cln'], ['🍯', 'はちみつ', 'ベトベトの', 1, 2, 7, 0, 'stk'],
  ['🍄', 'まだらキノコ', '毒入り', 4, 1, 2, 0, 'poi'], ['🌶️', '火吹きトウガラシ', '激辛の', 6, 0, 3, 1, ''],
  ['🍧', 'かき氷', 'キンキンの', 2, 2, 7, 2, ''], ['🥤', 'シュワシュワ水', 'シュワシュワの', 2, 1, 7, 3, ''],
  ['🧪', 'なぞの薬', 'あやしい', 3, 0, 9, 0, 'gmb'], ['♨️', '温泉のもと', '湯けむりの', 0, 3, 9, 1, ''],
  ['🥚', '大きなたまご', '生まれそうな', 2, 1, 4, 0, 'lck'], ['🧄', 'ニンニク', 'くさい', 4, 2, 4, 0, 'crs'],
  ['🍵', 'にがいお茶', 'しぶい', 0, 3, 6, 0, 'cln'],
  // 火・氷・雷
  ['🔥', 'たいまつ', '燃える', 8, 1, 0, 1, ''], ['🧊', '氷のかたまり', '凍える', 6, 6, 0, 2, ''],
  ['⚡', 'カミナリ石', 'しびれる', 8, 2, 0, 3, ''], ['🌋', 'ひとかけの溶岩', 'ドロドロの', 14, 1, 0, 1, 'hvy'],
  ['⛄', '雪だるま', 'ひんやりした', 3, 8, 1, 2, ''], ['🔋', '大きな電池', '充電ずみの', 5, 5, 0, 3, ''],
  ['🧲', '磁石', '引きよせる', 4, 4, 0, 3, 'stl'], ['🌨️', 'びんづめの吹雪', '吹きあれる', 7, 1, 0, 2, 'aoe'],
  // へんな物
  ['🍀', '四つ葉', 'ついてる', 1, 2, 3, 0, 'lck'], ['💀', 'しゃべるドクロ', '呪われた', 6, 2, 0, 0, 'crs'],
  ['🦇', 'コウモリ', '血を吸う', 7, 1, 0, 0, 'drn'], ['🕸️', 'クモの巣', 'ネバネバの', 2, 5, 0, 0, 'stk'],
  ['📯', '大音量のラッパ', 'さわがしい', 7, 1, 0, 0, 'aoe'], ['📕', '分厚い本', 'むずかしい', 5, 6, 0, 0, ''],
  ['💎', '原石', 'かがやく', 6, 6, 4, 0, ''], ['🪨', '石ころ', 'ただの', 4, 4, 0, 0, ''],
  ['🦆', 'アヒル', 'ガーガー鳴く', 3, 3, 3, 0, 'lck'], ['🧻', 'トイレの紙', '白くて長い', 1, 3, 2, 0, 'ret'],
  ['🐝', 'ハチの巣', '刺してくる', 5, 2, 1, 0, 'poi']
];
const NI = ITEMS.length;
// ---------------- 特別レシピ: 合体していない2つを合わせると(順番はどちらでも)、決まった物になる ----------------
// [材料, 材料, 絵, 名前, 呼び名, 攻, 守, 癒, 属性, 性質]
const REC = [
  ['見習いの剣', '鍛冶ハンマー', '🌟', '鍛えぬいた名剣', '名人が打った', 20, 6, 0, 0, 'prc'],
  ['大きなたまご', '鉄なべ', '🥘', '工房の目玉焼き', '焼きたての', 4, 6, 20, 1, 'lck'],
  ['丸パン', '骨つき肉', '🍔', '山もりバーガー', '山もりの', 5, 4, 24, 0, ''],
  ['花火の筒', 'まるいバクダン', '🎇', '夜空の大輪', '夜空をそめる', 18, 0, 0, 1, 'aoe bst'],
  ['かき氷', '火吹きトウガラシ', '🍲', '冷やし激辛なべ', '熱いのか冷たいのか分からない', 12, 6, 14, 2, 'gmb'],
  ['大きな電池', '磁石', '🛰️', '電磁とばし機', '電磁力の', 18, 6, 0, 3, 'prc stl'],
  ['まだらキノコ', 'なぞの薬', '🫕', 'ぐつぐつ毒なべ', '煮つまった', 13, 2, 6, 0, 'poi:3'],
  ['コウモリ', 'しゃべるドクロ', '🌑', '月のない夜', 'まっくらな', 15, 5, 0, 0, 'drn:2 crs'],
  ['雪だるま', '氷のかたまり', '🏔️', '歩く雪山', '雪山みたいな', 14, 18, 0, 2, ''],
  ['四つ葉', '鉄のサイコロ', '🎰', '大当たりの輪', '大当たりの', 14, 12, 10, 0, 'gmb:2 lck:2'],
  ['アヒル', '原石', '🐥', '黄金アヒル', '黄金の', 13, 13, 13, 0, 'lck:2'],
  ['石ころ', '分厚い本', '🗿', '物知りの石', '物知りな', 9, 18, 0, 0, 'ref:2'],
  ['トイレの紙', 'せっけん', '📜', '清めの巻物', '清らかな', 4, 10, 14, 0, 'cln ret'],
  ['ハチの巣', 'はちみつ', '👑', '女王バチの怒り', '女王の', 13, 5, 8, 0, 'poi:2 aoe'],
  ['大音量のラッパ', 'カミナリ石', '🥁', 'カミナリ太鼓', '鳴りひびく', 17, 4, 0, 3, 'aoe:2'],
  ['手かがみ', '原石', '🔮', 'うつし身の大鏡', 'うつし返す', 6, 18, 0, 0, 'ref:3'],
  ['サボテン', 'カメのこうら', '🦔', 'トゲ山ガメ', 'トゲ山の', 8, 20, 0, 0, 'thn:3'],
  ['毛糸のマフラー', '温泉のもと', '🏮', 'ぽかぽか宿', 'ぽかぽかの', 0, 12, 20, 1, 'cln'],
  ['石ころ', '石ころ', '⛰️', 'ただの大きな石', 'ただただ大きい', 14, 14, 0, 0, ''],
  ['ふうせん', 'まるいバクダン', '🛸', '空とぶバクダン', '空から落ちる', 17, 0, 0, 0, 'bst:2 prc:2'],
  ['くさり鎌', '工房のとびら', '🕳️', '開かずの間', '二度と開かない', 9, 19, 0, 0, 'stk'],
  ['つり針', 'アヒル', '🎣', 'アヒル釣り名人', '名人の', 12, 6, 5, 0, 'stl:2 lck'],
  ['骨太の雨がさ', 'ふうせん', '🪁', '風まかせのタコ', '風に乗る', 6, 12, 2, 0, 'par:3'],
  ['もどり刃', 'トイレの紙', '🌀', '終わらない紙ふぶき', '終わらない', 11, 9, 4, 0, 'ret:3']
];
const trOf = s => (s ? s.split(' ') : []).map(x => { const [k, l] = x.split(':'); return [k, l ? +l : 1]; });
// 元になる物の一覧。0〜59 がアイテム、60〜 が特別レシピでできる物
const BASE = ITEMS.map(x => ({ ic: x[0], nm: x[1], ad: x[2], a: x[3], g: x[4], h: x[5], el: x[6], tr: trOf(x[7]) }))
  .concat(REC.map(x => ({ ic: x[2], nm: x[3], ad: x[4], a: x[5], g: x[6], h: x[7], el: x[8], tr: trOf(x[9]) })));
const idxOf = nm => ITEMS.findIndex(x => x[1] === nm);
const pk2 = (a, b) => a < b ? a * 1000 + b : b * 1000 + a;
const RMAP = new Map(REC.map((x, i) => [pk2(idxOf(x[0]), idxOf(x[1])), NI + i]));

// ---------------- ハプニング ----------------
const HAP = {
  fog:  { nm: '濃い霧', ic: '🌫️', d: 'この周は、ほかの人のHPが見えない' },
  rain: { nm: '素材の雨', ic: '🌠', d: '全員がアイテムを2つ拾う' },
  hot:  { nm: '炉の暴走', ic: '♨️', d: 'この周に合体した物は、攻が2倍になる(1つの物につき1回だけ)' },
  wind: { nm: 'いたずらな風', ic: '🍃', d: '手持ちを全部、次の順番の人にわたす' },
  rust: { nm: 'サビの雨', ic: '🌧️', d: 'この周は、守りの数字が半分になる' },
  feast:{ nm: 'ごちそうの日', ic: '🍽️', d: 'この周は、食べたときの回復が2倍になる' },
  rage: { nm: 'カッカする日', ic: '😤', d: 'この周は、攻撃の威力が1.5倍になる' }
};
const HK = Object.keys(HAP);

// =====================================================================
//  ゲームの中身(画面も通信も使わない。ホスト・CPU・図鑑・シミュレーションが同じものを使う)
//  it = { u: 番号, b: 元の物, ad: [2つ目にした物…], a, g, h, el, tr: [[性質, Lv]…], n: 何個分, x: 炉の暴走ずみ }
// =====================================================================
const mk = (u, b) => { const t = BASE[b]; return { u, b, ad: [], a: t.a, g: t.g, h: t.h, el: t.el, tr: t.tr.map(x => x.slice()), n: b < NI ? 1 : 2, x: 0 }; };
const lv = (it, k) => { const t = it.tr.find(x => x[0] === k); return t ? t[1] : 0; };
// 名前: いちばん新しい2つの呼び名 + 元の名前(同じ物どうしは「超」)
function nameOf(it){
  const c = it.ad.slice(-2).reverse();
  let s = ''; c.forEach(b => { s += b === it.b ? '超' : BASE[b].ad; });
  return s + BASE[it.b].nm;
}
// 合体: 1つ目 + 2つ目の60%。属性と性質は2つ目が優先。o = { hot: 炉の暴走 }
function fuse(A, B, u, o){
  o = o || {};
  const r = A.n === 1 && B.n === 1 ? RMAP.get(pk2(A.b, B.b)) : undefined;
  let it;
  if(r !== undefined) it = mk(u, r);
  else{
    const add = (x, y) => Math.round(x + y * CFG.MIX);
    const tr = [];
    B.tr.concat(A.tr).forEach(([k, l]) => { const t = tr.find(x => x[0] === k); if(t) t[1] = Math.min(CFG.LV_MAX, t[1] + l); else if(tr.length < CFG.TR_MAX) tr.push([k, l]); });
    it = { u, b: A.b, ad: A.ad.concat([B.b]).slice(-2), a: add(A.a, B.a), g: add(A.g, B.g), h: add(A.h, B.h), el: B.el || A.el, tr, n: Math.min(99, A.n + B.n), x: A.x || B.x };
  }
  if(o.hot && !it.x){ it.a *= 2; it.x = 1; }
  it.a = Math.min(CFG.CAP, it.a); it.g = Math.min(CFG.CAP, it.g); it.h = Math.min(CFG.CAP, it.h);
  return it;
}
// 守りの数字が、相手の属性でどう変わるか
const elMul = (atkEl, gEl) => beats(atkEl, gEl) ? .5 : beats(gEl, atkEl) ? 2 : 1;

// hot: 炉の熱が始まる周(0 = なし)
function newGame(ids, rnd, hot){
  const n = ids.length, hp = CFG.HP[Math.max(2, Math.min(8, n))];
  const od = ids.slice(); for(let i = n - 1; i > 0; i--){ const j = Math.floor(rnd() * (i + 1)); [od[i], od[j]] = [od[j], od[i]]; }
  const G = { rnd, od, P: new Map(), ti: -1, rd: 0, hap: '', lastHap: '', uid: 1, stamp: 0, cur: -1, hot: CFG.HOTS.includes(hot) ? hot : CFG.HOT_R };
  od.forEach(id => G.P.set(id, { id, hp, max: hp, hand: [], poi: 0, crs: 0, stk: 0, late: 0, out: 0 }));
  od.forEach(id => give(G, id, CFG.HAND));
  return G;
}
const P = (G, id) => G.P.get(id);
const alive = G => G.od.filter(id => !P(G, id).out);
function give(G, id, n){
  const p = P(G, id); let c = 0;
  for(let i = 0; i < n && p.hand.length < CFG.MAX; i++){ p.hand.push(mk(G.uid++, Math.floor(G.rnd() * NI))); c++; }
  return c;
}
const hurt = (p, d) => { const x = Math.max(0, Math.round(d)); p.hp = Math.max(0, p.hp - x); return x; };
const healP = (p, d) => { const b = p.hp; p.hp = Math.min(p.max, p.hp + Math.max(0, Math.round(d))); return p.hp - b; };
// HPが0の人を脱落にする(同時に倒れた人は、同じ順位)
function bury(G){
  const d = alive(G).filter(id => P(G, id).hp <= 0); if(!d.length) return d;
  G.stamp++; d.forEach(id => { const p = P(G, id); p.out = G.stamp; p.hand = []; p.poi = p.crs = p.stk = 0; });
  return d;
}
const over = G => alive(G).length <= 1;
// 順位: [[1位…], [2位…], …]
function ranks(G){
  const m = new Map(); G.od.forEach(id => { const o = P(G, id).out || 1e9; if(!m.has(o)) m.set(o, []); m.get(o).push(id); });
  return Array.from(m.keys()).sort((a, b) => b - a).map(k => m.get(k));
}
// 次の人へ。周が変わったら { round: true }
function nextTurn(G){
  let wrap = G.ti < 0;
  for(let i = 0; i < G.od.length; i++){
    G.ti++; if(G.ti >= G.od.length){ G.ti = 0; wrap = true; }
    if(!P(G, G.od[G.ti]).out) break;
  }
  G.cur = G.od[G.ti];
  if(wrap){ G.rd++; G.hap = ''; }
  return wrap;
}
const heatAt = (hot, rd) => (rd - hot + 1) * CFG.HOT_D;
// 周のはじめ: ハプニング(2周目から)と、炉の熱(長引いたとき)
function roundStart(G){
  const ev = [];
  if(G.rd < 2) return ev;
  const c = HK.filter(k => k !== G.lastHap); G.hap = G.lastHap = c[Math.floor(G.rnd() * c.length)];
  ev.push({ k: 'hap', h: G.hap });
  const al = alive(G);
  if(G.hap === 'rain') al.forEach(id => give(G, id, 2));
  if(G.hap === 'wind'){ const hs = al.map(id => P(G, id).hand); al.forEach((id, i) => { P(G, id).hand = hs[(i - 1 + al.length) % al.length]; }); }
  if(G.hot && G.rd >= G.hot){
    const d = heatAt(G.hot, G.rd);
    al.forEach(id => hurt(P(G, id), d)); ev.push({ k: 'heat', d }); const dead = bury(G); if(dead.length) ev.push({ k: 'dead', ids: dead });
  }
  return ev;
}
// 番のはじめ: 毒 → 拾う。stk は、この番のあいだだけ合体を止める
function turnStart(G){
  const p = P(G, G.cur), ev = [];
  if(p.poi > 0){ const d = hurt(p, p.poi); p.poi--; ev.push({ k: 'poi', id: p.id, d }); const dead = bury(G); if(dead.length){ ev.push({ k: 'dead', ids: dead }); return ev; } }
  p.nofu = p.stk ? 1 : 0; p.stk = 0;
  const c = give(G, p.id, Math.max(0, CFG.DRAW - p.late)); p.late = 0;
  ev.push({ k: 'turn', id: p.id, n: c });
  return ev;
}
function take(p, u){ const i = p.hand.findIndex(x => x.u === u); return i < 0 ? null : p.hand.splice(i, 1)[0]; }
function doFuse(G, x, y){
  const p = P(G, G.cur); if(x === y || p.nofu) return null;
  if(!p.hand.some(i => i.u === x) || !p.hand.some(i => i.u === y)) return null;
  const at = p.hand.findIndex(i => i.u === x), A = p.hand[at], B = p.hand.find(i => i.u === y);
  const it = fuse(A, B, G.uid++, { hot: G.hap === 'hot' });
  p.hand[at] = it; take(p, y);
  return { it, rec: it.b >= NI && !it.ad.length && A.n === 1 && B.n === 1 };
}
const gmbK = (G, it) => { const l = lv(it, 'gmb'); if(!l) return 1; const lo = [0, .3, .6][l - 1], hi = [2.2, 2.4, 2.6][l - 1]; return lo + G.rnd() * (hi - lo); };
// 使ったあと: もどる・幸運・重い
function used(G, id, it, ev){
  const p = P(G, id); if(p.out) return;
  const r = lv(it, 'ret'); if(r && G.rnd() < .3 * r && p.hand.length < CFG.MAX){ p.hand.push(it); ev.push({ k: 'ret', id }); }
  const l = lv(it, 'lck'); if(l) give(G, id, l);
  const h = lv(it, 'hvy'); if(h) p.late = Math.min(CFG.DRAW, p.late + h);
}
// ---------- 攻撃 ----------
function atkStart(G, u, to){
  const p = P(G, G.cur), it = p.hand.find(x => x.u === u); if(!it || it.a <= 0) return null;
  const all = lv(it, 'aoe'), oth = alive(G).filter(id => id !== G.cur);
  if(!all && !oth.includes(to)) return null;
  take(p, u);
  let pow = (it.a + lv(it, 'bst') * 6) * gmbK(G, it) * (all ? .6 + .1 * all : 1) * (G.hap === 'rage' ? 1.5 : 1);
  pow = Math.max(1, Math.round(pow));
  return { from: G.cur, it, pow, wave: (all ? oth : [to]).map(id => ({ id, pow })), seen: new Set(all ? oth : [to]), hop: 0, tot: 0 };
}
function guardSum(G, gs, atk){
  let s = 0; gs.forEach(([it, k]) => { s += it.g * k * elMul(atk.it.el, it.el); });
  if(G.hap === 'rust') s *= .5;
  return Math.round(s * (1 - .3 * lv(atk.it, 'prc')));
}
// 守りがそろったら、まとめて結果を出す。defs = Map(id → [アイテムの番号…])
function atkResolve(G, W, defs){
  const ev = [], from = P(G, W.from), next = [];
  W.wave.forEach(w => {
    const p = P(G, w.id); if(!p || p.out) return;
    const us = Array.from(new Set(defs.get(w.id) || [])).slice(0, CFG.GUARDS);
    const its = us.map(u => take(p, u)).filter(Boolean);
    const g = guardSum(G, its.map(it => [it, gmbK(G, it)]), W), left = Math.max(0, w.pow - g), blk = Math.min(w.pow, g);
    const e = { k: 'hit', id: w.id, pow: w.pow, g, d: 0, its, fx: [] };
    ev.push(e);
    const best = (k, its2) => its2.reduce((m, it) => Math.max(m, lv(it, k)), 0);
    const pl = best('par', its);
    let flown = false;
    if(left > 0 && pl && G.rnd() < [.6, .8, 1][pl - 1]){
      const c = alive(G).filter(id => id !== w.id && !W.seen.has(id) && P(G, id).hp > 0);
      flown = true;
      if(c.length){ const t = c[Math.floor(G.rnd() * c.length)]; W.seen.add(t); next.push({ id: t, pow: left }); e.to = t; } else e.to = -1;
    }
    if(left > 0 && !flown){
      const cs = p.crs; p.crs = 0;
      e.d = hurt(p, left + cs); if(cs) e.fx.push(['crs', cs]);
      const it = W.it;
      if(lv(it, 'poi')){ p.poi = Math.min(CFG.POI_MAX, p.poi + 2 * lv(it, 'poi')); e.fx.push(['poi', p.poi]); }
      if(lv(it, 'crs')) p.crs += 4 * lv(it, 'crs');
      if(lv(it, 'stk')) p.stk = 1;
      if(w.id !== W.from){
        if(lv(it, 'drn') && !from.out && from.hp > 0){ const h = healP(from, e.d * .3 * lv(it, 'drn')); if(h) e.fx.push(['drn', h]); }
        for(let i = 0; i < lv(it, 'stl') && p.hand.length; i++){ const t = p.hand.splice(Math.floor(G.rnd() * p.hand.length), 1)[0]; if(from.hand.length < CFG.MAX) from.hand.push(t); e.fx.push(['stl', 1]); }
      }
      for(let i = 0; i < lv(it, 'brk') && p.hand.length; i++){ p.hand.splice(Math.floor(G.rnd() * p.hand.length), 1); e.fx.push(['brk', 1]); }
    }
    W.tot += e.d;
    if(w.id !== W.from){
      let back = 0; its.forEach(it => { back += 3 * lv(it, 'thn'); });
      back += Math.round(blk * .35 * best('ref', its));
      if(back > 0){ hurt(from, back); e.back = back; }
    }
    its.forEach(it => used(G, w.id, it, ev));
  });
  W.wave = next; W.hop++;
  if(!next.length){
    const b = lv(W.it, 'bst'); if(b){ hurt(from, 2 * b); ev.push({ k: 'self', id: W.from, d: 2 * b }); }
    if(from.hp > 0) used(G, W.from, W.it, ev);
  }
  const dead = bury(G); if(dead.length) ev.push({ k: 'dead', ids: dead });
  W.wave = W.wave.filter(w => !P(G, w.id).out);
  return ev;
}
// ---------- 食べる・食べさせる ----------
function doEat(G, u, to){
  const p = P(G, G.cur), t = P(G, to), it = p.hand.find(x => x.u === u); if(!it || it.h <= 0 || !t || t.out) return null;
  take(p, u);
  const ev = [], e = { k: 'eat', id: p.id, to, it, h: healP(t, it.h * gmbK(G, it) * (G.hap === 'feast' ? 2 : 1)) }; ev.push(e);
  if(lv(it, 'cln')){ t.poi = t.crs = t.stk = 0; }
  else{
    if(lv(it, 'poi')) t.poi = Math.min(CFG.POI_MAX, t.poi + 2 * lv(it, 'poi'));
    if(lv(it, 'crs')) t.crs += 4 * lv(it, 'crs');
    if(lv(it, 'stk')) t.stk = 1;
  }
  used(G, p.id, it, ev);
  return ev;
}
const doSeek = G => [{ k: 'seek', id: G.cur, n: give(G, G.cur, CFG.SEEK) }];

// =====================================================================
//  CPU の考え方(本人から見える情報だけで決める)
//  V = { me, hand, hap, nofu, pl: [{ id, hp, max, n, out }] }  hp は見えないとき -1
// =====================================================================
const atkVal = it => (it.a + 6 * lv(it, 'bst')) * (lv(it, 'gmb') ? 1 + .1 * lv(it, 'gmb') : 1) * (1 + .12 * lv(it, 'prc')) + 2.5 * lv(it, 'poi') + 2 * lv(it, 'stl') + 1.5 * lv(it, 'brk') + 2 * lv(it, 'crs') + .1 * it.a * lv(it, 'drn');
const useVal = it => Math.max(it.a, it.g, it.h) + it.tr.length;
function aiTurn(V, rnd, o){
  o = o || {};
  const me = V.pl.find(p => p.id === V.me), oth = V.pl.filter(p => !p.out && p.id !== V.me);
  const hand = V.hand, hpr = me.hp / me.max, m = oth.length, sum = it => atkVal(it) * (lv(it, 'aoe') ? (.6 + .1 * lv(it, 'aoe')) * Math.min(m, 3) : 1);
  // 回復
  const food = hand.filter(it => it.h >= 6 && !lv(it, 'poi') && !lv(it, 'crs')).sort((a, b) => b.h - a.h)[0];
  if(food && me.hp >= 0 && (hpr < .35 || (hpr < .6 && food.h >= 14)) && rnd() < .8) return { a: 'eat', u: food.u, to: V.me };
  const best = hand.filter(it => it.a > 0).sort((a, b) => sum(b) - sum(a))[0];
  // 合体: 攻撃をのばせて、守りに使う物は残しておく
  if(!V.nofu && !o.noFuse && hand.length >= 4 && best){
    let top = null;
    for(const A of hand) for(const B of hand){
      if(A === B) continue;
      const it = fuse(A, B, 0, { hot: V.hap === 'hot' });
      const rec = it.b >= NI && A.n === 1 && B.n === 1 && !it.ad.length;
      const lossG = Math.max(A.g, B.g) >= 7 && it.a > it.g ? 3 : 0;
      const gain = Math.max(sum(it) - sum(best), rec ? useVal(it) - Math.max(useVal(A), useVal(B)) : -9) - lossG;
      if(!top || gain > top.gain) top = { x: A.u, y: B.u, gain };
    }
    if(top && top.gain >= (o.min || 3.5) && hand.length > (o.keep || 4)) return { a: 'fu', x: top.x, y: top.y };
  }
  if(!best || (sum(best) < 7 && hand.length <= 5)) return { a: 'seek' };
  // ねらう相手: 倒せそうな人 > 手持ちが少ない人 > 適当
  const t = oth.map(p => ({ id: p.id, s: rnd() * 14 + (p.hp >= 0 && p.hp <= best.a ? 12 : 0) + (9 - p.n) + (p.hp >= 0 ? (1 - p.hp / p.max) * 5 : 0) })).sort((a, b) => b.s - a.s)[0];
  return { a: 'at', u: best.u, to: t ? t.id : -1 };
}
// 守り: いちばんむだの少ない組み合わせを3つまで
function aiGuard(V, atk, pow, rnd){
  const me = V.pl.find(p => p.id === V.me), c = V.hand.filter(it => it.g > 0);
  const k = it => it.g * elMul(atk.el, it.el) * (V.hap === 'rust' ? .5 : 1) * (1 - .3 * lv(atk, 'prc'));
  let best = { s: -pow * (pow >= me.hp ? 5 : 1), us: [] };
  const ev = us => {
    const g = us.reduce((s, it) => s + k(it), 0), par = us.reduce((s, it) => Math.max(s, lv(it, 'par')), 0);
    const left = Math.max(0, pow - g) * (par ? [.4, .2, 0][par - 1] : 1);
    const cost = us.reduce((s, it) => s + 1.6 + useVal(it) * .22, 0), back = us.reduce((s, it) => s + 1.5 * lv(it, 'thn') + 1.5 * lv(it, 'ref'), 0);
    const s = -left * (left >= me.hp ? 5 : 1) - cost + back + rnd() * .5;
    if(s > best.s) best = { s, us: us.map(x => x.u) };
  };
  for(let i = 0; i < c.length; i++){ ev([c[i]]); for(let j = i + 1; j < c.length; j++){ ev([c[i], c[j]]); for(let l = j + 1; l < c.length; l++) ev([c[i], c[j], c[l]]); } }
  return best.us;
}
const viewOf = (G, id) => ({ me: id, hand: P(G, id).hand, hap: G.hap, nofu: P(G, id).nofu, pl: G.od.map(x => { const p = P(G, x); return { id: x, hp: G.hap === 'fog' && x !== id ? -1 : p.hp, max: p.max, n: p.hand.length, out: p.out }; }) });

const SIM = { newGame, P, alive, over, ranks, nextTurn, roundStart, turnStart, doFuse, atkStart, atkResolve, doEat, doSeek, aiTurn, aiGuard, viewOf, fuse, mk, nameOf, lv, BASE, NI, REC, RMAP, pk2, TR, TK, HAP, HK, CFG, give, guardSum };
// =====================================================================
//  通信で送る形と、受け取ったときの確認
// =====================================================================
const pack = it => [it.u, it.b, it.ad, it.a, it.g, it.h, it.el, it.tr, it.n, it.x];
const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const isId = v => int(v, 0, 99);
function unpack(x){
  if(!Array.isArray(x) || x.length !== 10) return null;
  const [u, b, ad, a, g, h, el, tr, n, hx] = x;
  if(!int(u, 0, 1e6) || !int(b, 0, BASE.length - 1) || !Array.isArray(ad) || ad.length > 2 || !ad.every(v => int(v, 0, BASE.length - 1))) return null;
  if(![a, g, h].every(v => int(v, 0, 2 * CFG.CAP)) || !int(el, 0, 3) || !int(n, 1, 99) || !int(hx, 0, 1)) return null;
  if(!Array.isArray(tr) || tr.length > CFG.TR_MAX || !tr.every(t => Array.isArray(t) && t.length === 2 && TK.includes(t[0]) && int(t[1], 1, CFG.LV_MAX))) return null;
  return { u, b, ad: ad.slice(), a, g, h, el, tr: tr.map(t => [t[0], t[1]]), n, x: hx };
}
const items = (l, max) => { const r = (Array.isArray(l) ? l : []).slice(0, max).map(unpack); return r.every(Boolean) ? r : null; };
const EK = ['hap', 'heat', 'dead', 'poi', 'turn', 'atk', 'hit', 'self', 'ret', 'eat', 'seek', 'fu', 'late'];
const packEv = e => { const o = Object.assign({}, e); if(o.it) o.it = pack(o.it); if(o.its) o.its = o.its.map(pack); return o; };
function readEv(e){
  if(!e || !EK.includes(e.k)) return null;
  const o = { k: e.k }, num = k => { if(int(e[k], -1, 9999)) o[k] = e[k]; };
  ['id', 'to', 'd', 'n', 'h', 'g', 'pow', 'back', 'all'].forEach(num);
  if(e.k === 'hap'){ if(!HK.includes(e.h)) return null; o.h = e.h; }
  if(e.k === 'dead'){ if(!Array.isArray(e.ids) || !e.ids.every(isId)) return null; o.ids = e.ids.slice(0, 8); }
  else if(e.k !== 'hap' && e.k !== 'heat' && !isId(o.id)) return null;
  if(e.k === 'atk' || e.k === 'eat'){ o.it = unpack(e.it); if(!o.it) return null; }
  if(e.k === 'hit'){ o.its = items(e.its, CFG.GUARDS); if(!o.its) return null; o.fx = (Array.isArray(e.fx) ? e.fx : []).filter(f => Array.isArray(f) && TK.includes(f[0]) && int(f[1], 0, 999)).slice(0, 8); }
  return o;
}
// ホストから届いた「いまの様子」を確かめて、使いやすい形にする(おかしければ null)
const PHS = ['intro', 'hap', 'turn', 'def', 'show', 'end'];
function readView(m){
  if(!m || m.t !== 'v' || !int(m.s, 1, 1e9) || !int(m.st, 0, 1e9) || !PHS.includes(m.ph) || !int(m.rd, 0, 999) || !int(m.fn, 0, 1e6)) return null;
  if(!Array.isArray(m.pl) || !m.pl.length || m.pl.length > 8) return null;
  const pl = m.pl.map(x => Array.isArray(x) && isId(x[0]) && int(x[1], -1, 999) && int(x[2], 1, 999) && int(x[3], 0, 99) && int(x[4], 0, 99) && int(x[5], 0, 999) && int(x[6], 0, 1) && int(x[7], 0, 99) && int(x[8], 0, 9)
    ? { id: x[0], hp: x[1], max: x[2], n: x[3], poi: x[4], crs: x[5], stk: x[6], out: x[7], late: x[8] } : null);
  const hand = items(m.hand, CFG.MAX); if(!pl.every(Boolean) || !hand) return null;
  const v = { s: m.s, st: m.st, ph: m.ph, rd: m.rd, fn: m.fn, hap: HK.includes(m.hap) ? m.hap : '', cur: isId(m.cur) ? m.cur : -1, ms: int(m.ms, 0, 6e5) ? m.ms : 0, mt: int(m.mt, 1, 6e5) ? m.mt : 1, nofu: m.nofu === 1 ? 1 : 0, ht: CFG.HOTS.includes(m.ht) ? m.ht : 0, hand, pl, atk: null, dn: Array.isArray(m.dn) ? m.dn.filter(isId).slice(0, 8) : [], ev: [], rk: null };
  if(m.atk && isId(m.atk.f)){
    const it = unpack(m.atk.it), w = (Array.isArray(m.atk.w) ? m.atk.w : []).slice(0, 8).filter(x => Array.isArray(x) && isId(x[0]) && int(x[1], 0, 9999)).map(x => ({ id: x[0], pow: x[1] }));
    if(it) v.atk = { f: m.atk.f, it, w, hop: int(m.atk.hop, 0, 20) ? m.atk.hop : 0 };
  }
  (Array.isArray(m.ev) ? m.ev : []).slice(0, 60).forEach(x => { if(Array.isArray(x) && int(x[0], 1, 1e9) && int(x[1], 0, 1e9)){ const e = readEv(x[2]); if(e) v.ev.push({ n: x[0], st: x[1], e }); } });
  if(Array.isArray(m.rk)) v.rk = m.rk.filter(Array.isArray).slice(0, 8).map(g => g.filter(isId).slice(0, 8)).filter(g => g.length);
  return v;
}

// =====================================================================
//  見た目の部品(文字は textContent だけで出す)
// =====================================================================
const el = (t, c, s) => { const e = document.createElement(t); if(c) e.className = c; if(s !== undefined) e.textContent = s; return e; };
const btn = (c, s, fn) => { const b = el('button', c, s); b.type = 'button'; b.addEventListener('click', fn); return b; };
// 絵: 元の物 + 最後に合体した物を右下に小さく
function icon(it, cls){
  const w = el('span', 'fg-ic' + (it.el ? ' e' + it.el : '') + (cls ? ' ' + cls : '')); w.appendChild(el('span', 'm', BASE[it.b].ic));
  if(it.ad.length) w.appendChild(el('span', 's', BASE[it.ad[it.ad.length - 1]].ic));
  return w;
}
function stats(it){
  const s = el('span', 'fg-st');
  [['a', '攻', it.a], ['g', '守', it.g], ['h', '癒', it.h]].forEach(([c, t, v]) => { const x = el('i', c + (v ? '' : ' z')); x.appendChild(el('small', '', t)); x.appendChild(document.createTextNode(String(v))); s.appendChild(x); });
  return s;
}
const trShort = it => it.tr.map(([k, l]) => TR[k].ic + TR[k].nm + (l > 1 ? l : '')).join(' ');
const elName = e => e ? EL_IC[e] + EL[e] : '';
function detail(it, long){
  const d = el('div', 'fg-det'); d.appendChild(icon(it, 'big'));
  const r = el('div', 'r'); r.appendChild(el('b', '', nameOf(it)));
  const l = el('div', 'l'); l.appendChild(stats(it)); if(it.el) l.appendChild(el('em', 'fg-el e' + it.el, elName(it.el))); r.appendChild(l);
  it.tr.forEach(([k, lv0]) => r.appendChild(el('p', '', TR[k].ic + ' ' + TR[k].nm + ' Lv' + lv0 + (long === false ? '' : ': ' + TR[k].d(lv0)))));
  d.appendChild(r); return d;
}
// 出来事を文にする
function evText(e, nm){
  const N = id => nm(id);
  switch(e.k){
    case 'hap': return HAP[e.h].ic + ' ' + HAP[e.h].nm + ' — ' + HAP[e.h].d;
    case 'heat': return '🔥 炉の熱で、全員に ' + e.d + ' ダメージ';
    case 'dead': return '💀 ' + e.ids.map(N).join('・') + ' が脱落';
    case 'poi': return '☠️ ' + N(e.id) + ' は毒で ' + e.d + ' ダメージ';
    case 'turn': return '▶ ' + N(e.id) + ' の番' + (e.n ? '(' + e.n + 'つ拾った)' : '(拾えなかった)');
    case 'atk': return '⚔️ ' + N(e.id) + ' → ' + (e.all ? '全員' : N(e.to)) + ' : ' + nameOf(e.it) + '(威力 ' + e.pow + ')';
    case 'hit': {
      const s = (e.its.length ? '🛡️ ' + e.its.map(nameOf).join('・') + ' で守り ' + e.g + ' → ' : '');
      const r = e.to !== undefined ? '残り ' + (e.pow - e.g) + ' を' + (e.to >= 0 ? ' ' + N(e.to) + ' に受け流した!' : 'かわした!') : e.d ? e.d + ' ダメージ' : '防ぎきった!';
      const f = e.fx.map(([k, v]) => k === 'crs' ? '呪いで+' + v : k === 'poi' ? '毒' + v : k === 'drn' ? '吸血+' + v : k === 'stl' ? '1つぬすまれた' : '1つこわされた');
      return N(e.id) + ' ' + s + r + (f.length ? '(' + f.join('・') + ')' : '') + (e.back ? ' / 攻撃した人に ' + e.back + ' 返した' : '');
    }
    case 'self': return '💥 ' + N(e.id) + ' も爆発で ' + e.d + ' ダメージ';
    case 'ret': return '🔁 ' + N(e.id) + ' の手持ちに、使った物がもどってきた';
    case 'eat': return '🍽️ ' + N(e.id) + (e.id === e.to ? ' は ' : ' が ' + N(e.to) + ' に ') + nameOf(e.it) + (e.id === e.to ? ' を食べた' : ' を食べさせた') + '(HP +' + e.h + ')';
    case 'seek': return '🔎 ' + N(e.id) + ' は ' + e.n + 'つ拾った';
    case 'fu': return '🔨 ' + N(e.id) + ' が何かを合体させた';
    case 'late': return '⏰ ' + N(e.id) + ' は時間切れ';
  }
  return '';
}

// =====================================================================
//  ルール(ロビーと図鑑の両方で使う)
// =====================================================================
const RULE = [
  '2〜8人で遊べる。全員が鍛冶屋。アイテムを' + CFG.HAND + 'つ持って始まり、順番に「自分の番」が来る。HPが0になったら脱落、最後まで残った人の勝ち(はじめのHPは人数で変わる: ' + Object.keys(CFG.HP).map(n => n + '人' + CFG.HP[n]).join('・') + ')',
  '自分の番のはじめに' + CFG.DRAW + 'つ拾う(手持ちは最大' + CFG.MAX + 'つ。いっぱいのときは拾えない)',
  'どのアイテムも「攻・守・癒」の3つの数字を持っている。攻撃にも守りにも食べ物にも使える',
  '自分の番には、好きな2つを何回でも合体できる。どんな組み合わせでも必ず何かができて、できた物もまた合体できる',
  '合体は「1つ目の数字 + 2つ目の数字の60%」。属性と性質は2つ目が優先。順番を逆にすると別の物になる',
  '決まった2つを合体させると「特別レシピ」の強い物になる',
  '合体のあと、「攻撃する」「食べる・食べさせる」「さがす(' + CFG.SEEK + 'つ拾う)」のどれか1つをすると、番が終わる。使った物はなくなる',
  '攻撃された人は、' + CFG.GUARDS + 'つまで出して守れる。攻撃の威力から、守りの合計を引いた分がダメージ',
  '属性は 火→氷→雷→火 の順に強い。守りの属性が負けていると守りは半分、勝っていると2倍',
  '2周目から、周のはじめにハプニングが1つ起きる',
  '炉の熱: ホストが選んだ周(' + CFG.HOTS.filter(Boolean).join('・') + '周目、または「なし」)から、周のはじめに全員が' + CFG.HOT_D + 'ダメージ(1周ごとに' + CFG.HOT_D + 'ずつ増える)',
  '自分の番は' + CFG.TURN_MS / 1000 + '秒、守りは' + CFG.DEF_MS / 1000 + '秒まで。時間切れだと、番なら「さがす」、守りなら「そのまま受ける」になる',
  '武器・性質・合体・ルールは、試合中いつでも「図鑑」で確認できる(図鑑を開いているあいだも時間は進む)'
];

// =====================================================================
//  図鑑(試合中いつでも開ける。ロビーからも開ける)
// =====================================================================
let LIVE = null;                    // いまの試合: { v(), log, nm(id), left(), mine(): '' | 'turn' | 'def' }
let bkTab = 'rule', bkFlt = 'all', bkPick = [null, null], bkSlot = 0, bkT = 0;
const bookOpen = () => { const b = document.getElementById('a-cat'); return !!b && b.classList.contains('on') && !!b.querySelector('#fg-book'); };
function closeBook(){ clearInterval(bkT); if(bookOpen()){ document.getElementById('a-cat').classList.remove('on'); document.body.classList.remove('catopen'); } }
function showCatalog(tab){
  const box = document.getElementById('a-cat'); if(!box) return;
  if(typeof tab === 'string') bkTab = tab; else bkTab = LIVE ? 'now' : 'rule';
  box.textContent = '';
  const head = el('div', 'cat-h'); head.appendChild(el('b', '', '図鑑'));
  const st = el('span', 'fg-bst'); st.id = 'fg-bst'; head.appendChild(st);
  head.appendChild(btn('cat-x', '閉じる', closeBook)); box.appendChild(head);
  const tabs = el('div', 'fg-tabs'); tabs.id = 'fg-book';
  const T = [['rule', 'ルール'], ['item', 'アイテム'], ['tr', '性質・属性'], ['mix', '合体しらべ'], ['rec', '特別レシピ'], ['hap', 'ハプニング']];
  if(LIVE) T.unshift(['now', 'いま'], ['log', 'きろく']);
  T.forEach(([k, t]) => { const b = btn('', t, () => { bkTab = k; draw(); }); b.dataset.k = k; tabs.appendChild(b); });
  box.appendChild(tabs);
  const body = el('div', 'cat-b fg-bb'); body.id = 'fg-bb'; box.appendChild(body);
  function draw(){ tabs.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.k === bkTab)); drawBook(body); body.scrollTop = 0; }
  draw(); box.classList.add('on'); document.body.classList.add('catopen');
  clearInterval(bkT); const tick = () => { if(!bookOpen()){ clearInterval(bkT); return; } bookStatus(); }; tick(); bkT = setInterval(tick, 300);
}
function bookStatus(){
  const s = document.getElementById('fg-bst'); if(!s) return;
  const k = LIVE ? LIVE.mine() : '';
  s.textContent = k ? (k === 'turn' ? 'あなたの番! ' : '攻撃されてる! ') + 'あと' + Math.max(0, Math.ceil(LIVE.left() / 1000)) + '秒' : '';
}
// 新しい様子が届いたとき、「いま」と「きろく」だけ描き直す
function bookRefresh(){ if(bookOpen() && (bkTab === 'now' || bkTab === 'log')){ const b = document.getElementById('fg-bb'), y = b.scrollTop; drawBook(b); b.scrollTop = y; } }
function drawBook(b){
  b.textContent = '';
  const note = t => b.appendChild(el('p', 'cat-note', t)), sec = t => b.appendChild(el('div', 'eyebrow', t));
  const rows = l => { const s = el('div', 'cat-sec'); l.forEach(([a, ...t]) => { const r = el('div', 'cat-row'); r.appendChild(el('b', '', a)); t.forEach(x => r.appendChild(el('span', '', x))); s.appendChild(r); }); b.appendChild(s); };
  const itemRow = (it, sub) => { const r = el('div', 'fg-row'); r.appendChild(icon(it)); const c = el('div', 'c'); c.appendChild(el('b', '', nameOf(it))); if(sub) c.appendChild(el('span', 'sub', sub)); const l = el('div', 'l'); l.appendChild(stats(it)); if(it.el) l.appendChild(el('em', 'fg-el e' + it.el, elName(it.el))); c.appendChild(l); if(it.tr.length) c.appendChild(el('span', 'tr', trShort(it))); r.appendChild(c); return r; };
  if(bkTab === 'now' && LIVE && LIVE.v()){
    const v = LIVE.v();
    sec(v.rd + '周目'); if(v.hap) rows([[HAP[v.hap].ic + ' ' + HAP[v.hap].nm, HAP[v.hap].d]]); else note('この周のハプニングはなし(2周目から起きる)');
    note('🔥 炉の熱: ' + (!v.ht ? 'なし' : v.rd >= v.ht ? 'いま毎周ダメージ中(次の周は ' + heatAt(v.ht, v.rd + 1) + ')' : v.ht + '周目から'));
    sec('みんなの様子(上から順番)');
    rows(v.pl.map(p => { const s = []; if(p.poi) s.push('☠️毒' + p.poi + '(番のはじめに' + p.poi + 'ダメージ)'); if(p.crs) s.push('🕯️呪い(次に受けるダメージ+' + p.crs + ')'); if(p.stk) s.push('🕸️次の番に合体できない'); if(p.late) s.push('🪨次に拾える数−' + p.late);
      return [(p.id === v.cur && !p.out ? '▶ ' : '') + LIVE.nm(p.id), p.out ? '脱落' : 'HP ' + (p.hp < 0 ? '?' : p.hp) + '/' + p.max + '・手持ち ' + p.n + 'つ'].concat(s); }));
    sec('自分の手持ち'); const s = el('div', 'cat-sec'); if(v.hand.length) v.hand.forEach(it => s.appendChild(detail(it))); else s.appendChild(el('p', 'cat-note', '何も持っていない')); b.appendChild(s);
  }else if(bkTab === 'log' && LIVE){
    note('新しい順'); const s = el('div', 'cat-sec fg-log'); LIVE.log.slice().reverse().forEach(t => s.appendChild(el('p', '', t))); b.appendChild(s);
  }else if(bkTab === 'item'){
    note('全部で' + NI + '種類。拾うときは、どれも同じ確率で出る');
    const f = el('div', 'fg-flt');
    [['all', '全部'], ['a', '攻が高い'], ['g', '守が高い'], ['h', '癒が高い'], ['1', '🔥火'], ['2', '❄️氷'], ['3', '⚡雷']].forEach(([k, t]) => { const x = btn(bkFlt === k ? 'on' : '', t, () => { bkFlt = k; drawBook(b); }); f.appendChild(x); }); b.appendChild(f);
    let l = BASE.slice(0, NI).map((x, i) => mk(0, i));
    if('agh'.includes(bkFlt)) l = l.filter(it => it[bkFlt] === Math.max(it.a, it.g, it.h)).sort((x, y) => y[bkFlt] - x[bkFlt]); else if(bkFlt !== 'all') l = l.filter(it => it.el === +bkFlt);
    const s = el('div', 'cat-sec'); l.forEach(it => s.appendChild(itemRow(it, '2つ目にすると「' + BASE[it.b].ad + '〜」'))); b.appendChild(s);
  }else if(bkTab === 'tr'){
    sec('属性'); rows([['🔥火 → ❄️氷 → ⚡雷 → 🔥火', '矢印の先に強い', '守りの属性が攻撃に負けている: 守りが半分', '守りの属性が攻撃に勝っている: 守りが2倍', 'どちらかに属性がない・同じ属性: そのまま']]);
    sec('性質'); note('1つの物に最大' + CFG.TR_MAX + '種類、Lvは' + CFG.LV_MAX + 'まで。同じ性質を合体させるとLvが足し算になる。4種類目からは消える(2つ目に選んだ物の性質が優先)');
    rows(TK.map(k => { const d = [1, 2, 3].map(TR[k].d), same = d[0] === d[2]; return [TR[k].ic + ' ' + TR[k].nm + '(' + TR[k].w + ')'].concat(same ? [d[0]] : d.map((t, i) => 'Lv' + (i + 1) + ': ' + t)); }));
  }else if(bkTab === 'mix'){
    note('2つ選ぶと、合体の結果が分かる。数字は「1つ目 + 2つ目の60%」、属性と性質は2つ目が優先');
    const sl = el('div', 'fg-slots');
    [0, 1].forEach(i => { const x = btn('fg-slot' + (bkSlot === i ? ' on' : ''), '', () => { bkSlot = i; drawBook(b); }); x.appendChild(el('small', '', (i + 1) + 'つ目')); if(bkPick[i]){ x.appendChild(icon(bkPick[i])); x.appendChild(el('b', '', nameOf(bkPick[i]))); } else x.appendChild(el('b', '', '下から選ぶ')); sl.appendChild(x); }); b.appendChild(sl);
    const [A, B] = bkPick, hot = !!(LIVE && LIVE.v() && LIVE.v().hap === 'hot');
    if(A && B){ sec('この順番' + (hot ? '(炉の暴走中: 攻2倍)' : '')); let s = el('div', 'cat-sec'); const r = fuse(A, B, 0, { hot }); s.appendChild(detail(r)); b.appendChild(s); const q = fuse(B, A, 0, { hot }); if(r.b < NI || r.ad.length){ sec('順番を逆にすると'); s = el('div', 'cat-sec'); s.appendChild(detail(q)); b.appendChild(s); } else note('✨ 特別レシピ! 順番はどちらでも同じ'); }
    const grid = l => { const g = el('div', 'fg-mini'); l.forEach(it => { const x = btn(bkPick.includes(it) ? 'on' : '', '', () => { bkPick[bkSlot] = it; bkSlot = 1 - bkSlot; const p = b.scrollTop; drawBook(b); b.scrollTop = p; }); x.appendChild(icon(it)); x.appendChild(el('span', '', nameOf(it))); g.appendChild(x); }); b.appendChild(g); };
    if(LIVE && LIVE.v() && LIVE.v().hand.length){ sec('自分の手持ち'); grid(LIVE.v().hand); }
    sec('全部のアイテム'); grid(BASE.slice(0, NI).map((x, i) => mk(0, i)));
  }else if(bkTab === 'rec'){
    note('まだ合体していない2つをこの組み合わせで合わせると、特別な物になる。順番はどちらでもよい');
    const s = el('div', 'cat-sec'); REC.forEach((x, i) => { const A = BASE[idxOf(x[0])], B = BASE[idxOf(x[1])]; s.appendChild(itemRow(mk(0, NI + i), A.ic + A.nm + ' + ' + B.ic + B.nm)); }); b.appendChild(s);
  }else if(bkTab === 'hap'){
    note('2周目から、周のはじめに1つ起きる。どれも同じ確率。同じものは続けて起きない'); rows(HK.map(k => [HAP[k].ic + ' ' + HAP[k].nm, HAP[k].d]));
    const ht = LIVE && LIVE.v() ? LIVE.v().ht : -1;
    sec('炉の熱'); note(ht === 0 ? 'この試合は「なし」' : ht > 0 ? 'この試合は' + ht + '周目から、周のはじめに全員がダメージを受ける。' + [0, 1, 2].map(i => (ht + i) + '周目 ' + heatAt(ht, ht + i)).join('、') + '…と増えていく' : 'ホストがロビーで選んだ周から、周のはじめに全員がダメージを受ける。' + [1, 2, 3].map(i => i * CFG.HOT_D).join('、') + '…と、1周ごとに増えていく(「なし」も選べる)');
  }else{ const ol = el('ol', 'fg-ol'); RULE.forEach(t => ol.appendChild(el('li', '', t))); b.appendChild(ol); }
}

// =====================================================================
//  ゲーム本体
// =====================================================================
window.NomiGames.forge = { id: 'forge', name: 'FORGE', _cfg: CFG, _sim: SIM, _read: readView, rules: RULE, showCatalog, make(E){
  const $ = E.$, PF = E.fx;
  const rndF = () => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] / 4294967296; };
  let stopped = false; const timers = [];
  const later = (fn, ms) => { const t = setTimeout(() => { if(!stopped) fn(); }, ms); timers.push(t); return t; };

  // ---------------- 参加者側 ----------------
  let v = null, lastEv = 0, sel = [], aim = '', sentKey = '', endAt = 0, barT = 0, warned = 0, wantNew = null, finT = 0;
  const log = [], ME = () => v && v.pl.find(p => p.id === E.myId);
  const live = { v: () => v, log, nm: id => E.nameOf(id), left: () => endAt - performance.now(), mine: () => mode() === 'turn' ? 'turn' : mode() === 'def' ? 'def' : '' };
  const key = () => v.st + ':' + v.fn;
  // いま自分ができること
  function mode(){
    if(!v) return 'wait'; const me = ME(); if(!me || me.out) return 'dead';
    if(v.ph === 'turn' && v.cur === E.myId) return sentKey === key() ? 'sent' : 'turn';
    if(v.ph === 'def' && v.atk && v.atk.w.some(w => w.id === E.myId)) return v.dn.includes(E.myId) || sentKey === key() ? 'sent' : 'def';
    return 'wait';
  }
  function onBegin(){
    stopped = false; v = null; lastEv = 0; sel = []; aim = ''; sentKey = ''; log.length = 0; LIVE = live; bkPick = [null, null]; bkSlot = 0;
    $('fg-top').textContent = 'FORGE'; $('fg-hap').textContent = ''; ['fg-pl', 'fg-stage', 'fg-panel', 'fg-hand'].forEach(id => { $(id).textContent = ''; });
    $('fg-stage').appendChild(el('b', '', '準備中…')); E.show('s-forge');
    PF.load(); PF.show(true, { amb: [0xff7847, 0xffb08f, 0xffd60a] });
    clearInterval(barT); barT = setInterval(tick, 150); timers.push(barT);
  }
  function tick(){
    if(stopped || !v) return;
    const left = endAt - performance.now(); $('fg-bar').firstElementChild.style.transform = 'scaleX(' + Math.max(0, Math.min(1, left / v.mt)).toFixed(3) + ')';
    const k = live.mine(); $('fg-bar').classList.toggle('hot', !!k && left < 6000);
    if(k && left < 6000 && left > 0 && Math.ceil(left / 1000) !== warned){ warned = Math.ceil(left / 1000); E.audio.beep(740, .05, .12); }
  }
  function onMsg(m){
    if(stopped) return; const n = readView(m); if(!n || (v && n.s <= v.s)) return;
    const old = v; v = n; endAt = performance.now() + v.ms; warned = 0;
    const newStep = !old || old.st !== v.st;
    sel = sel.filter(u => v.hand.some(i => i.u === u)); if(newStep){ aim = ''; if(v.ph === 'def' || (old && old.ph === 'def')) sel = []; }
    // 合体したばかりの物を選んでおく(続けて合体しやすいように)
    if(wantNew){ const it = v.hand.find(i => !wantNew.has(i.u)); if(it && v.ph === 'turn'){ sel = [it.u]; later(() => { const c = document.querySelector('#fg-hand [data-u="' + it.u + '"]'); if(c) PF.pop(c, { color: 0xffd60a, power: 1.2, star: true }); }, 30); } wantNew = null; }
    const fresh = v.ev.filter(x => x.n > lastEv).sort((a, b) => a.n - b.n);
    fresh.forEach(x => { lastEv = x.n; const t = evText(x.e, E.nameOf); if(t){ log.push(t); if(log.length > 200) log.shift(); } });
    render(); fresh.forEach((x, i) => effect(x.e, i)); bookRefresh();
    if(newStep && mode() === 'turn'){ E.vibrate([0, 60, 40, 60]); E.audio.beep(660, .08, .18); later(() => E.audio.beep(990, .12, .18), 90); }
    if(newStep && mode() === 'def'){ E.vibrate([0, 120, 50, 120]); E.audio.beep(300, .16, .22); }
    if(v.ph === 'end' && v.rk && !finT) finT = later(showFinal, 1500);
  }
  const tile = id => document.querySelector('#fg-pl [data-id="' + id + '"]');
  function effect(e, i){
    const at = (fn, ms) => later(fn, ms + Math.min(i, 8) * 160);
    if(e.k === 'fu'){ E.audio.beep(1760, .05, .14); at(() => E.audio.beep(2093, .12, .14), 90); const t = tile(e.id); if(t) PF.pop(t, { color: 0xff7847, power: .6 }); }
    else if(e.k === 'hap'){ PF.slam(HAP[e.h].nm, { color: 0xffd60a, size: 48 }); E.audio.beep(520, .2, .2); at(() => E.audio.beep(390, .3, .2), 180); }
    else if(e.k === 'atk'){ E.audio.beep(420, .1, .2); at(() => { const a = tile(e.id); v.pl.forEach(p => { if(a && !p.out && (e.all ? p.id !== e.id : p.id === e.to)){ const b = tile(p.id); if(b) PF.streak(a, b, [0xffffff, 0xff7847, 0x7fd8ff, 0xffe14d][e.it.el]); } }); }, 120); }
    else if(e.k === 'hit') at(() => { const t = tile(e.id); if(e.d){ if(t) PF.hitEl(t, 0xff453a, Math.min(1, e.d / 15)); E.audio.beep(150, .18, .26); if(e.id === E.myId) E.vibrate([0, 150, 50, 150]); } else { if(t) PF.pop(t, { color: 0x7fd8ff, power: .8 }); E.audio.beep(1320, .08, .16); } if(e.to >= 0){ const b = tile(e.to); if(t && b) PF.streak(t, b, 0xffffff); } }, 60);
    else if(e.k === 'eat'){ E.audio.beep(784, .1, .16); at(() => E.audio.beep(1046, .14, .16), 100); const t = tile(e.to); if(t) PF.pop(t, { color: 0x30e0a1, power: 1 }); }
    else if(e.k === 'dead') at(() => { e.ids.forEach(id => { const t = tile(id); if(t) PF.shatter(t, 0xff453a); }); E.audio.boom(.6); }, 300);
    else if(e.k === 'poi' || e.k === 'heat' || e.k === 'self') E.audio.beep(200, .15, .18);
  }

  function render(){
    $('fg-top').textContent = v.rd ? v.rd + '周目' : 'FORGE'; $('fg-hap').textContent = v.hap ? HAP[v.hap].ic + ' ' + HAP[v.hap].nm : '';
    // みんな
    const pb = $('fg-pl'), md = mode(); pb.textContent = '';
    v.pl.forEach(p => {
      const me = p.id === E.myId, can = aim && !p.out && (aim === 'eat' || !me);
      const t = btn('fg-p' + (me ? ' me' : '') + (p.out ? ' dead' : '') + (p.id === v.cur && !p.out ? ' cur' : '') + (v.ph === 'def' && v.atk && v.atk.w.some(w => w.id === p.id) ? ' tgt' : '') + (can ? ' can' : ''), '', () => { if(can && aim) act(aim, p.id); });
      t.dataset.id = p.id; t.appendChild(el('b', '', E.nameOf(p.id)));
      const nv = el('span', 'v'); if(p.out) nv.textContent = '脱落'; else{ nv.appendChild(el('small', '', 'HP')); nv.appendChild(document.createTextNode(p.hp < 0 ? '?' : String(p.hp))); } t.appendChild(nv);
      const hp = el('span', 'hp'); hp.appendChild(el('i')); hp.firstElementChild.style.width = (p.hp < 0 ? 100 : Math.max(0, 100 * p.hp / p.max)) + '%'; if(p.hp >= 0 && p.hp / p.max < .35) hp.classList.add('low'); if(p.hp < 0) hp.classList.add('fog'); t.appendChild(hp);
      t.appendChild(el('span', 'n', p.out ? '' : '🎒' + p.n));
      t.appendChild(el('span', 's', p.out ? '' : (p.poi ? '☠️' + p.poi : '') + (p.crs ? '🕯️' + p.crs : '') + (p.stk ? '🕸️' : '') + (v.dn.includes(p.id) && v.ph === 'def' ? '✓' : '')));
      pb.appendChild(t);
    });
    $('s-forge').classList.toggle('aim', !!aim); stage(); panel(md); hand(md);
  }
  function stage(){
    const s = $('fg-stage'); s.textContent = '';
    const scene = v.ev.filter(x => x.st === v.st).map(x => x.e), big = (t, sub) => { s.appendChild(el('b', '', t)); if(sub) s.appendChild(el('p', '', sub)); };
    if(v.ph === 'intro') big('全員が鍛冶屋。何でも合体させて戦え!', '順番はランダム(上の左からの順)。炉の熱は' + (v.ht ? v.ht + '周目から' : 'なし'));
    else if(v.ph === 'def' && v.atk){
      const a = v.atk; s.appendChild(detail(a.it));
      big(E.nameOf(a.f) + ' → ' + a.w.map(w => E.nameOf(w.id)).join('・'), (a.hop ? '受け流された攻撃! ' : '') + '威力 ' + (a.w[0] ? a.w[0].pow : 0) + ' — 守りを選んでいるよ');
    }else if(v.ph === 'turn'){ big(v.cur === E.myId ? 'あなたの番!' : E.nameOf(v.cur) + ' の番…'); scene.filter(e => e.k !== 'turn').slice(-3).forEach(e => s.appendChild(el('p', '', evText(e, E.nameOf)))); }
    else if(v.ph === 'end') big('決着!');
    if(v.ph === 'hap' || v.ph === 'show' || v.ph === 'end') scene.slice(-9).forEach(e => { const p = el('p', e.k === 'dead' ? 'bad' : e.k === 'hap' ? 'hap' : '', evText(e, E.nameOf)); if((e.k === 'hit' || e.k === 'eat') && (e.id === E.myId || e.to === E.myId)) p.classList.add('me'); s.appendChild(p); });
  }
  function act(a, to){ if(mode() !== 'turn') return; const u = sel[0]; if(a !== 'seek' && !Number.isInteger(u)) return; sentKey = key(); aim = ''; E.audio.init(); E.vibrate(20); E.send({ t: 'act', st: v.st, a, u: a === 'seek' ? 0 : u, to: Number.isInteger(to) ? to : -1 }, true); render(); }
  function panel(md){
    const p = $('fg-panel'); p.textContent = ''; p.className = md;
    const its = sel.map(u => v.hand.find(i => i.u === u)).filter(Boolean), row = el('div', 'fg-btns');
    if(md === 'dead'){ p.appendChild(el('p', 'fg-hint', '脱落 — 観戦中(図鑑はいつでも見られるよ)')); return; }
    if(md === 'def'){
      const w = v.atk.w.find(x => x.id === E.myId), at = v.atk.it; let g = 0, luck = false;
      its.forEach(it => { g += it.g * elMul(at.el, it.el); if(lv(it, 'gmb')) luck = true; }); g = Math.round(g * (v.hap === 'rust' ? .5 : 1) * (1 - .3 * lv(at, 'prc')));
      const me = ME(), d = Math.max(0, w.pow - g), dd = d ? d + me.crs : 0;
      const h = el('div', 'fg-calc'); [['威力', w.pow, ''], ['−', '', 'o'], ['守り', g, 'g'], ['=', '', 'o'], ['ダメージ', dd, dd >= me.hp ? 'bad' : dd ? 'a' : 'g']].forEach(([t, n, c]) => { const x = el('span', c); x.appendChild(el('small', '', t)); if(n !== '') x.appendChild(el('b', '', String(n))); h.appendChild(x); }); p.appendChild(h);
      p.appendChild(el('p', 'fg-hint', (its.length ? (luck ? '🎲 運まかせの物があるので、結果は変わるよ' : its.some(i => lv(i, 'par')) ? '💨 残ったダメージを受け流せるかも' : 'あと' + (CFG.GUARDS - its.length) + 'つ出せるよ') : '下から、守りに使う物を' + CFG.GUARDS + 'つまで選んでね') + (dd >= me.hp ? '(このままだと脱落!)' : '')));
      const go = us => { if(mode() !== 'def') return; sentKey = key(); E.audio.init(); E.vibrate(20); E.send({ t: 'def', st: v.st, us }, true); render(); };
      const a = btn('btn main', 'これで守る', () => go(sel.slice(0, CFG.GUARDS))); a.disabled = !its.length; row.appendChild(btn('btn', 'そのまま受ける', () => go([]))); row.appendChild(a); p.appendChild(row); return;
    }
    if(md === 'sent'){ p.appendChild(el('p', 'fg-hint', v.ph === 'def' ? 'ほかの人を待ってるよ…' : '…')); return; }
    const mine = md === 'turn';
    if(aim && its.length === 1){
      p.appendChild(el('p', 'fg-hint', nameOf(its[0]) + (aim === 'eat' ? ' — だれに食べさせる?' : ' — だれを攻撃する?')));
      const g = el('div', 'fg-tg'); v.pl.filter(x => !x.out && (aim === 'eat' || x.id !== E.myId)).forEach(x => { const t = btn('', x.id === E.myId ? '自分' : E.nameOf(x.id), () => act(aim, x.id)); t.appendChild(el('small', '', 'HP ' + (x.hp < 0 ? '?' : x.hp))); g.appendChild(t); }); p.appendChild(g);
      row.appendChild(btn('btn', 'やめる', () => { aim = ''; render(); })); p.appendChild(row); return;
    }
    if(its.length === 2){
      const r = fuse(its[0], its[1], 0, { hot: v.hap === 'hot' }), rec = r.b >= NI && its[0].n === 1 && its[1].n === 1;
      p.appendChild(el('p', 'fg-hint', (rec ? '✨特別レシピ! ' : '') + nameOf(its[0]) + ' + ' + nameOf(its[1]) + ' =')); p.appendChild(detail(r));
      if(!mine) p.appendChild(el('p', 'fg-hint', '下見中。自分の番に合体できるよ')); else if(v.nofu) p.appendChild(el('p', 'fg-hint', '🕸️ ネバネバで、この番は合体できない!'));
      row.appendChild(btn('btn', '⇄ 順番を逆に', () => { sel.reverse(); render(); }));
      if(mine){ const f = btn('btn main', '🔨 合体する', () => { if(mode() !== 'turn' || wantNew) return; wantNew = new Set(v.hand.map(i => i.u)); E.audio.init(); E.vibrate([0, 30, 40, 50]); E.send({ t: 'fu', st: v.st, x: sel[0], y: sel[1] }, true); }); f.disabled = !!v.nofu; row.appendChild(f); }
      p.appendChild(row); return;
    }
    if(its.length === 1) p.appendChild(detail(its[0])); else p.appendChild(el('p', 'fg-hint', mine ? 'アイテムを1つ選ぶと使える。2つ選ぶと合体!' : 'まっている間に、2つ選ぶと合体の下見ができるよ'));
    if(!mine) return;
    if(its.length === 1){
      const it = its[0], oth = v.pl.filter(x => !x.out && x.id !== E.myId);
      const a = btn('btn main', '⚔️ 攻撃', () => { if(lv(it, 'aoe')) act('at', -1); else if(oth.length === 1) act('at', oth[0].id); else{ aim = 'at'; render(); } }); a.disabled = it.a <= 0;
      const h = btn('btn', '🍽️ 食べる', () => { aim = 'eat'; render(); }); h.disabled = it.h <= 0; row.appendChild(h); row.appendChild(a);
    }
    row.insertBefore(btn('btn', '🔎 さがす(+' + CFG.SEEK + ')', () => act('seek')), row.firstChild); p.appendChild(row);
  }
  // 手持ちは 攻 → 守 → 癒 の順にならべる(見た目だけ)
  const main = it => it.a >= it.g && it.a >= it.h ? 'a' : it.g >= it.h ? 'g' : 'h', ORD = { a: 0, g: 1, h: 2 }, LB = { a: '攻', g: '守', h: '癒' };
  function hand(md){
    const b = $('fg-hand'); b.textContent = ''; if(md === 'dead') return;
    v.hand.slice().sort((x, y) => ORD[main(x)] - ORD[main(y)] || x[main(x)] - y[main(y)] || x.u - y.u).forEach(it => {
      const k = sel.indexOf(it.u), c = btn('fg-c' + (k >= 0 ? ' on' : '') + (it.el ? ' e' + it.el : '') + (it.b >= NI ? ' rec' : ''), '', () => {
        const m2 = mode(); if(m2 === 'sent') return; const i = sel.indexOf(it.u); aim = '';
        if(i >= 0) sel.splice(i, 1); else if(m2 === 'def'){ if(sel.length < CFG.GUARDS) sel.push(it.u); } else { if(sel.length >= 2) sel = []; sel.push(it.u); }
        E.vibrate(10); render();
      });
      c.dataset.u = it.u; if(k >= 0) c.appendChild(el('span', 'k', String(k + 1)));
      c.appendChild(icon(it)); c.setAttribute('aria-label', nameOf(it));
      // 大きい数字: 守るときは「この攻撃に対する守り」、それ以外はいちばん高い数字
      const def = md === 'def', m = def ? 'g' : main(it), n = def ? Math.round(it.g * elMul(v.atk.it.el, it.el) * (v.hap === 'rust' ? .5 : 1)) : it[m];
      const nb = el('span', 'num ' + m); nb.appendChild(el('small', '', LB[m])); nb.appendChild(document.createTextNode(String(n))); c.appendChild(nb); if(def && !n) c.classList.add('no');
      c.appendChild(el('span', 'o', ['a', 'g', 'h'].filter(x => x !== m && it[x]).map(x => LB[x] + it[x]).join(' ')));
      c.appendChild(el('span', 't', EL_IC[it.el] + it.tr.map(([x, l]) => TR[x].ic + (l > 1 ? l : '')).join('')));
      b.appendChild(c);
    });
  }
  function showFinal(){
    closeBook(); const rk = v.rk, lines = []; let r = 1;
    rk.forEach((g, i) => { g.forEach(id => { const p = v.pl.find(x => x.id === id); lines.push({ a: r + '位  ' + E.nameOf(id), b: i === 0 && p && !p.out ? 'HP ' + p.hp + ' で生き残り' : '脱落', cls: i === 0 ? 'win' : i === rk.length - 1 ? 'lose' : '' }); }); r += g.length; });
    const w = rk[0]; if(!w) return;
    later(() => PF.confetti(120), 200);
    E.showResult({ title: 'FORGE', reason: v.rd + '周目で決着', pen: w.length > 1 ? '引き分け: ' + w.map(E.nameOf).join('・') : w[0] === E.myId ? 'あなたの勝ち' : E.nameOf(w[0]) + ' の勝ち', lines, stats: '' });
  }
  $('fg-book-btn').onclick = () => showCatalog();

  // ---------------- ホスト(審判) ----------------
  const H = { G: null, ph: 'idle', st: 0, s: 0, fn: 0, W: null, defs: new Map(), ev: [], en: 0, T: 0, endAt: 0, mt: 1, rk: null };
  function phase(ph, ms, next){ H.ph = ph; H.st++; clearTimeout(H.T); H.mt = ms; H.endAt = performance.now() + ms; if(next) H.T = setTimeout(() => { if(!stopped) next(); }, ms + (ph === 'turn' || ph === 'def' ? 1200 : 0)); }
  const note = l => l.forEach(e => H.ev.push([++H.en, H.st, packEv(e)]));
  function push(){
    const G = H.G, ms = Math.max(0, Math.round(H.endAt - performance.now())); H.s++;
    if(H.ev.length > 60) H.ev.splice(0, H.ev.length - 60);
    // いまの場面の出来事は必ず、前の場面の出来事は大きくなりすぎない分だけ送る
    const now = H.ev.filter(x => x[1] === H.st); let size = JSON.stringify(now).length; const ev = now.slice();
    for(let i = H.ev.length - now.length - 1; i >= 0; i--){ size += JSON.stringify(H.ev[i]).length; if(size > 2200) break; ev.unshift(H.ev[i]); }
    E.players().forEach(({ id }) => {
      const me = G.P.get(id);
      const m = { t: 'v', s: H.s, st: H.st, ph: H.ph, rd: G.rd, hap: G.hap, ht: G.hot, cur: G.cur, ms, mt: H.mt, fn: H.fn, hand: me ? me.hand.map(pack) : [], ev,
        pl: G.od.map(x => { const p = G.P.get(x); return [x, G.hap === 'fog' && x !== id && !p.out && H.ph !== 'end' ? -1 : p.hp, p.max, p.hand.length, p.poi, p.crs, p.stk, p.out, p.late]; }) };
      if(me && me.nofu && G.cur === id) m.nofu = 1;
      if(H.W && H.ph === 'def'){ m.atk = { f: H.W.from, it: pack(H.W.it), w: H.W.wave.map(w => [w.id, w.pow]), hop: H.W.hop }; m.dn = Array.from(H.defs.keys()); }
      if(H.rk) m.rk = H.rk;
      E.hostSend(id, m, true);
    });
  }
  // ロビーで選んだ「炉の熱」
  const readHot = () => { const b = document.querySelector('#l-forge button[data-r].on'), x = b ? parseInt(b.dataset.r, 10) : CFG.HOT_R; return CFG.HOTS.includes(x) ? x : CFG.HOT_R; };
  function hostStart(){
    stopHost(); Object.assign(H, { st: 0, s: 0, fn: 0, W: null, ev: [], en: 0, rk: null }); H.defs = new Map();
    H.G = newGame(E.players().map(p => p.id), rndF, readHot()); phase('intro', CFG.FIRST_MS, advance); push();
  }
  function finish(){ if(H.ph === 'end') return; H.rk = ranks(H.G); H.W = null; H.G.cur = -1; phase('end', 1500, null); push(); }
  function advance(){
    const G = H.G; H.W = null; if(over(G)){ finish(); return; }
    if(nextTurn(G)){ const ev = roundStart(G); if(ev.length){ phase('hap', CFG.HAP_MS, () => over(G) ? finish() : goTurn()); note(ev); push(); return; } }
    goTurn();
  }
  function goTurn(){
    const G = H.G; if(P(G, G.cur).out){ advance(); return; }
    const ev = turnStart(G);
    if(P(G, G.cur).out){ phase('show', CFG.SHOW_MS, advance); note(ev); push(); return; }
    phase('turn', CFG.TURN_MS, () => endAct([{ k: 'late', id: G.cur }].concat(doSeek(G)))); note(ev); push();
  }
  function endAct(ev){ phase('show', CFG.SHOW_MS - 1000, advance); note(ev); push(); }
  function wave(first){
    const G = H.G, W = H.W; H.defs = new Map();
    W.wave.forEach(w => { if(!P(G, w.id).hand.some(i => i.g > 0)) H.defs.set(w.id, []); });     // 守れる物がない人は、待たない
    const all = W.wave.every(w => H.defs.has(w.id)); phase('def', all ? 2200 : CFG.DEF_MS, resolve);
    if(first) note([{ k: 'atk', id: W.from, to: W.wave[0].id, all: W.wave.length > 1 ? 1 : 0, it: W.it, pow: W.pow }]); push();
  }
  function resolve(){
    if(H.ph !== 'def') return; const n = H.W.wave.length, ev = atkResolve(H.G, H.W, H.defs);
    phase('show', CFG.SHOW_MS + 500 * Math.min(4, n - 1), () => { if(H.W && H.W.wave.length && !over(H.G)) wave(false); else advance(); }); note(ev); push();
  }
  function hostOnMsg(id, m){
    const G = H.G; if(!G || !m || m.st !== H.st || !G.P.has(id) || P(G, id).out) return;
    if(H.ph === 'turn' && id === G.cur){
      if(m.t === 'fu' && int(m.x, 1, 1e6) && int(m.y, 1, 1e6)){ const r = doFuse(G, m.x, m.y); if(!r) return; H.fn++; note([{ k: 'fu', id }]); push(); }
      else if(m.t === 'act'){
        if(m.a === 'seek') endAct(doSeek(G));
        else if(m.a === 'eat' && int(m.u, 1, 1e6) && isId(m.to)){ const ev = doEat(G, m.u, m.to); if(ev) endAct(ev); }
        else if(m.a === 'at' && int(m.u, 1, 1e6) && int(m.to, -1, 99)){ const W = atkStart(G, m.u, m.to); if(W){ H.W = W; wave(true); } }
      }
    }else if(H.ph === 'def' && m.t === 'def' && H.W.wave.some(w => w.id === id) && !H.defs.has(id) && Array.isArray(m.us) && m.us.length <= CFG.GUARDS && m.us.every(u => int(u, 1, 1e6))){
      const own = P(G, id).hand; H.defs.set(id, Array.from(new Set(m.us)).filter(u => own.some(i => i.u === u)));
      if(H.W.wave.every(w => H.defs.has(w.id))) resolve(); else push();
    }
  }
  function hostOnLeave(id){
    const G = H.G; if(!G || H.ph === 'end' || !G.P.has(id) || P(G, id).out) return;
    P(G, id).hp = 0; const d = bury(G); note([{ k: 'dead', ids: d }]);
    if(over(G)){ finish(); return; }
    if(H.ph === 'turn' && G.cur === id){ advance(); return; }
    if(H.W){ H.W.wave = H.W.wave.filter(w => w.id !== id); H.defs.delete(id); if(H.ph === 'def' && H.W.wave.every(w => H.defs.has(w.id))){ if(H.W.wave.length) resolve(); else advance(); return; } }
    push();
  }
  function stopHost(){ clearTimeout(H.T); H.ph = 'idle'; H.G = null; }
  function stop(){ stopped = true; stopHost(); timers.forEach(t => { clearTimeout(t); clearInterval(t); }); timers.length = 0; if(LIVE === live){ closeBook(); LIVE = null; } PF.show(false); }
  return { onBegin, onMsg, hostStart, hostOnMsg, hostOnLeave, stop };
} };
})();
