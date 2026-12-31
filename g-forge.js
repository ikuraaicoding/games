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
  EL_P: .7, REA: 1.5, JLT: .7, OFR: 3, POT_P: .06, GA_P: .6,        // 属性の状態異常が起きる確率 / 連鎖の倍率 / しびれの威力 / 神わざに必要なお供え / 拾った物が守護神のツボになる確率 / 守護神が勝手に動く確率
  HP: { 2: 50, 3: 38, 4: 30, 5: 27, 6: 24, 7: 22, 8: 21 },
  HOT_R: 7, HOTS: [0, 3, 5, 7, 10], HOT_D: 3,             // 炉の熱: HOTS の中からホストが選んだ周(0=なし。はじめは HOT_R)から、周のはじめに全員がダメージ(1周ごとに3ずつ増える)
  TURN_MS: 45000, DEF_MS: 20000, HAP_MS: 3600, SHOW_MS: 3400, FIRST_MS: 2600, GA_MS: 2800
};

// ---------------- 属性: 火 → 氷 → 雷 → 火 の順に強い ----------------
const EL = ['', '火', '氷', '雷'], EL_IC = ['', '🔥', '❄️', '⚡'];
const beats = (a, b) => a > 0 && b > 0 && (a % 3) + 1 === b;     // a が b に強い

// ---------------- 状態異常 ----------------
// 毒と呪いは数で持つ。ほかは「次の自分の番が終わるまで」続く
const ST = {
  brn: { nm: 'やけど', ic: '🥵', d: 'HPが回復しない(食べても、吸血でも、神わざでも)' },
  frz: { nm: 'こごえ', ic: '🥶', d: '守りに出せるのが' + (CFG.GUARDS - 1) + 'つまでになり、番のはじめに拾える数が1つへる' },
  jlt: { nm: 'しびれ', ic: '😖', d: '自分の攻撃の威力が' + Math.round((1 - CFG.JLT) * 100) + '%下がる' },
  diz: { nm: 'めまい', ic: '😵', d: '攻撃する相手を選べず、ランダムになる' },
  hun: { nm: 'はらぺこ', ic: '🤤', d: '番のはじめに、手持ちでいちばん癒が高い物を勝手に食べてしまう(HPは回復しない)' },
  stk: { nm: 'ネバネバ', ic: '🕸️', d: '自分の番に合体できない' }
};
const SK = Object.keys(ST);
const EL_ST = ['', 'brn', 'frz', 'jlt'];                       // 属性の攻撃でなることがある状態異常
const elOf = k => EL_ST.indexOf(k);
const noSt = () => ({ brn: 0, frz: 0, jlt: 0, diz: 0, hun: 0, stk: 0 });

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
  stk: { nm: 'ネバネバ', ic: '🕸️', w: '攻・癒', d: () => 'ダメージを与えると(または食べさせると)、相手をネバネバ(次の番に合体できない)にする(Lvは関係なし)' },
  diz: { nm: 'ぐるぐる', ic: '😵', w: '攻・癒', d: () => 'ダメージを与えると(または食べさせると)、相手をめまい(攻撃の相手がランダム)にする(Lvは関係なし)' },
  hun: { nm: '腹ぺこ', ic: '🤤', w: '攻・癒', d: () => 'ダメージを与えると(または食べさせると)、相手をはらぺこ(食べ物を勝手に食べてしまう)にする(Lvは関係なし)' },
  pot: { nm: 'ツボ', ic: '🏺', w: 'ツボを使う', d: () => '自分の番に使うと、ランダムな守護神が1柱つく(番は終わらない)' },
  pry: { nm: 'ありがたい', ic: '🙏', w: 'お供え', d: l => 'お供えすると、神わざのゲージがさらに +' + l },
  par: { nm: '受け流し', ic: '💨', w: '守', d: l => '守るとき ' + [60, 80, 100][l - 1] + '% で、残ったダメージをほかのだれか(攻撃した人もふくむ)にそのまま流す' },
  ref: { nm: 'はね返し', ic: '🪞', w: '守', d: l => '守って防いだ分の ' + 35 * l + '% を、攻撃した人に返す' },
  thn: { nm: 'トゲ', ic: '📌', w: '守', d: l => '守りに使うと、攻撃した人に ' + 3 * l + ' ダメージ' },
  gmb: { nm: '運まかせ', ic: '🎲', w: '全部', d: l => '使うたびに数字が ' + [0, .3, .6][l - 1] + '〜' + [2.2, 2.4, 2.6][l - 1] + '倍 に変わる' },
  ret: { nm: 'もどる', ic: '🔁', w: '全部', d: l => '使ったあと ' + 30 * l + '% で手持ちにもどってくる' },
  lck: { nm: '幸運', ic: '🍀', w: '全部', d: l => '使うと、アイテムを ' + l + 'つ 拾う' },
  cln: { nm: '清め', ic: '✨', w: '癒', d: () => '食べると、状態異常が全部消える(Lvは関係なし)' },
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
  ['🐝', 'ハチの巣', '刺してくる', 5, 2, 1, 0, 'poi'],
  ['☄️', '火の玉', '飛んでくる', 9, 1, 0, 1, ''], ['🚂', '小さな蒸気機関', 'シュポシュポの', 6, 7, 0, 1, ''],
  ['🐟', '凍った魚', 'カチコチの', 9, 2, 3, 2, ''], ['🐧', '見習いペンギン', 'よちよち歩く', 4, 6, 2, 2, ''],
  ['⛈️', 'つかまえた雷雲', 'ゴロゴロ鳴る', 9, 1, 0, 3, ''], ['📡', '避雷アンテナ', 'ビリビリ受ける', 3, 8, 0, 3, ''],
  ['🍭', 'ぐるぐるアメ', '目が回る', 4, 1, 5, 0, 'diz'], ['🧭', '壊れた羅針盤', '方向オンチの', 7, 3, 0, 0, 'diz'],
  ['🍱', '空っぽの弁当箱', 'おなかがすく', 5, 5, 0, 0, 'hun'], ['⏰', '腹時計', 'グーグー鳴る', 7, 2, 0, 0, 'hun'],
  ['🔔', '金の鈴', 'ありがたい', 4, 5, 2, 0, 'pry'], ['🍡', 'お供えだんご', 'おそなえ用の', 1, 1, 7, 0, 'pry'],
  // 守護神のツボは、必ずいちばん最後に置く(出やすさがほかの物とちがうため)
  ['🏺', '守護神のツボ', '神さまが宿る', 2, 4, 0, 0, 'pot']
];
const NI = ITEMS.length, POT = NI - 1;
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
  ['もどり刃', 'トイレの紙', '🌀', '終わらない紙ふぶき', '終わらない', 11, 9, 4, 0, 'ret:3'],
  ['ぐるぐるアメ', '壊れた羅針盤', '🌪️', '大まわりの渦', 'ぐるんぐるんの', 16, 6, 4, 0, 'diz aoe'],
  ['空っぽの弁当箱', '腹時計', '👹', '底なしの胃袋', '何でも食べる', 16, 10, 0, 0, 'hun drn:2'],
  ['避雷アンテナ', 'つかまえた雷雲', '🌩️', '雷の通り道', '雷が通る', 19, 9, 0, 3, 'prc'],
  ['凍った魚', '見習いペンギン', '🍣', 'ペンギンのごちそう', 'ペンギンも喜ぶ', 9, 9, 18, 2, ''],
  ['火の玉', '小さな蒸気機関', '🚀', '空へ行く機関車', '空まで行く', 20, 9, 0, 1, 'bst'],
  ['金の鈴', 'お供えだんご', '🎐', 'お祭りのやぐら', 'お祭りの', 9, 9, 13, 0, 'pry:3']
];
const trOf = s => (s ? s.split(' ') : []).map(x => { const [k, l] = x.split(':'); return [k, l ? +l : 1]; });
// 元になる物の一覧。はじめがアイテム、そのあとが特別レシピでできる物
const BASE = ITEMS.map(x => ({ ic: x[0], nm: x[1], ad: x[2], a: x[3], g: x[4], h: x[5], el: x[6], tr: trOf(x[7]) }))
  .concat(REC.map(x => ({ ic: x[2], nm: x[3], ad: x[4], a: x[5], g: x[6], h: x[7], el: x[8], tr: trOf(x[9]) })));
const idxOf = nm => ITEMS.findIndex(x => x[1] === nm);
const pk2 = (a, b) => a < b ? a * 1000 + b : b * 1000 + a;
const RMAP = new Map(REC.map((x, i) => [pk2(idxOf(x[0]), idxOf(x[1])), NI + i]));

// ---------------- 守護神: p = 加護(いつも効く)、mv = 勝手にする [攻撃, 妨害]、w = 神わざ(お供えがたまると、自分の番に使える。使っても番は終わらない。守りでは防げない) ----------------
const GOD = [
  { k: 'hib', ic: '🐗', nm: 'ヒバナ丸', p: '火の攻撃の威力 +4', wn: '火の粉まつり', w: 'ほかの全員に火の6ダメージと、やけど',
    mv: [['火の粉ダッシュ', 'だれか1人に火の6ダメージ'], ['すすだらけ', 'だれか1人をやけどにする']] },
  { k: 'shi', ic: '🦢', nm: 'シモヨ', p: '攻撃されたとき、いつも守り +1(何も出さなくても)', wn: 'まっしろな夜', w: 'ほかの全員に氷の5ダメージと、こごえ',
    mv: [['つめたい羽ばたき', 'だれか2人に氷の2ダメージ'], ['床をツルツルに', 'だれか1人をこごえにする']] },
  { k: 'gor', ic: '🐯', nm: 'ゴロゾウ', p: '攻撃するとき、15%で威力が1.5倍', wn: '雷ひとつ', w: '選んだ1人に雷の13ダメージと、しびれ', one: 1,
    mv: [['寝言の雷', 'だれか1人に雷の1〜10ダメージ(ランダム)'], ['おどかしゴロゴロ', 'だれか1人をしびれにする']] },
  { k: 'iwa', ic: '🦏', nm: 'イワオ', p: 'ついている間、HPと最大HP +4', wn: '岩のとびら', w: 'HPを4回復して、次の自分の番まで、受ける攻撃と神わざのダメージが半分',
    mv: [['ずつき', 'だれか1人に6ダメージ'], ['うっかりふんづけ', 'だれか1人の手持ちを1つこわす']] },
  { k: 'man', ic: '🐷', nm: 'マンプク', p: '自分で食べたときの回復 +3', wn: '満腹ごはん', w: '自分の状態異常を全部消して、HPを12回復',
    mv: [['おなかアタック', 'だれか1人に5ダメージ'], ['つまみ食い', 'だれか1人の、癒がいちばん高い物を食べて、持ち主のHPを3回復']] },
  { k: 'nek', ic: '🐱', nm: 'ネコババ', p: '番のはじめに、40%でもう1つ拾う', wn: 'ごっそり', w: 'ほかの全員から、手持ちをランダムに1つずつうばう',
    mv: [['ひっかき二連発', '2ダメージを2回(1回ごとに相手はランダム)'], ['ちょろまかし', 'だれか1人から手持ちを1つうばって、持ち主にわたす']] },
  { k: 'tsu', ic: '🐿️', nm: 'ツギハギ', p: '合体してできた物の、攻と守が +1', wn: '打ち直し', w: '自分の手持ち全部の、攻と守が +4',
    mv: [['どんぐり投げ', '4ダメージを1〜2回(1回ごとに相手はランダム)'], ['糸をからませる', 'だれか1人をネバネバにする']] },
  { k: 'num', ic: '🐸', nm: 'ヌマコ', p: '攻撃でダメージを与えると、毒も1つく', wn: '沼のごちそう', w: 'ほかの全員に毒3と、ランダムな状態異常を1つ',
    mv: [['ベロでペチン', 'だれか1人に4ダメージと、毒2'], ['ぐるぐるにらみ', 'だれか1人をめまいにする']] }
];
const gk = p => p.gd >= 0 ? GOD[p.gd].k : '';

// ---------------- ハプニング ----------------
const HAP = {
  fog:  { nm: '煙もうもう', ic: '🌫️', d: 'この周は、ほかの人のHPが見えない' },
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

// 守護神がつく(すでにいれば、前の守護神とこうたい。ゲージはそのまま)。イワオは、ついている間だけHPと最大HPが多い
function setGod(p, g){
  if(gk(p) === 'iwa'){ p.max -= 4; p.hp = Math.min(p.hp, p.max); }
  p.gd = g; if(gk(p) === 'iwa'){ p.max += 4; p.hp += 4; }
}
// ツボを使う: いまの守護神のほかから、ランダムに1柱
function usePot(G, u){
  const p = P(G, G.cur), it = p.hand.find(x => x.u === u); if(!it || !lv(it, 'pot')) return null;
  take(p, u); const c = GOD.map((x, i) => i).filter(i => i !== p.gd), g = c[Math.floor(G.rnd() * c.length)]; setGod(p, g); return { gd: g };
}
// hot: 炉の熱が始まる周(0 = なし)
function newGame(ids, rnd, hot){
  const n = ids.length, hp = CFG.HP[Math.max(2, Math.min(8, n))];
  const od = ids.slice(); for(let i = n - 1; i > 0; i--){ const j = Math.floor(rnd() * (i + 1)); [od[i], od[j]] = [od[j], od[i]]; }
  const G = { rnd, od, P: new Map(), ti: -1, rd: 0, hap: '', lastHap: '', uid: 1, stamp: 0, cur: -1, hot: CFG.HOTS.includes(hot) ? hot : CFG.HOT_R };
  od.forEach(id => G.P.set(id, { id, hp, max: hp, hand: [], poi: 0, crs: 0, s: noSt(), late: 0, out: 0, gd: -1, gg: 0, shl: 0 }));
  od.forEach(id => give(G, id, CFG.HAND));
  return G;
}
const P = (G, id) => G.P.get(id);
const alive = G => G.od.filter(id => !P(G, id).out);
// 拾う物を決める: ツボは POT_P、ほかの物はどれも同じ確率
const drawB = G => { const x = G.rnd(); return x < CFG.POT_P ? POT : Math.min(POT - 1, Math.floor((x - CFG.POT_P) / (1 - CFG.POT_P) * POT)); };
function give(G, id, n){
  const p = P(G, id); let c = 0;
  for(let i = 0; i < n && p.hand.length < CFG.MAX; i++){ p.hand.push(mk(G.uid++, drawB(G))); c++; }
  return c;
}
const hurt = (p, d) => { const x = Math.max(0, Math.round(d)); p.hp = Math.max(0, p.hp - x); return x; };
const healP = (p, d) => { if(p.s.brn) return 0; const b = p.hp; p.hp = Math.min(p.max, p.hp + Math.max(0, Math.round(d))); return p.hp - b; };
// HPが0の人を脱落にする(同時に倒れた人は、同じ順位)
function bury(G){
  const d = alive(G).filter(id => P(G, id).hp <= 0); if(!d.length) return d;
  G.stamp++; d.forEach(id => { const p = P(G, id); p.out = G.stamp; p.hand = []; p.poi = p.crs = p.gg = p.shl = 0; p.s = noSt(); });
  return d;
}
const over = G => alive(G).length <= 1;
// 状態異常にする。自分の番のあいだになったときは、次の番が終わるまで続くように1つ多くする
const sick = (G, p, k) => { p.s[k] = Math.max(p.s[k], p.id === G.cur ? 2 : 1); };
const cure = p => { p.poi = p.crs = 0; p.s = noSt(); };
// 番の終わり: 「次の自分の番が終わるまで」の状態異常を1つ進める
function turnEnd(G){ const p = P(G, G.cur); if(p) SK.forEach(k => { if(p.s[k] > 0) p.s[k]--; }); }
// 属性のダメージ: 状態異常との「連鎖」と、新しい状態異常。[倍率, 起きたこと…]
const reacts = (el, p) => { const k = el ? SK.find(x => p.s[x] && elOf(x) > 0 && elOf(x) !== el) : ''; return k || ''; };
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
// 番のはじめ: 毒 → はらぺこ → 拾う
function turnStart(G){
  const p = P(G, G.cur), ev = [];
  if(p.poi > 0){ const d = hurt(p, p.poi); p.poi--; ev.push({ k: 'poi', id: p.id, d }); const dead = bury(G); if(dead.length){ ev.push({ k: 'dead', ids: dead }); return ev; } }
  p.shl = 0;
  if(p.s.hun && p.hand.length){ const it = p.hand.reduce((m, x) => x.h > m.h ? x : m); if(it.h > 0){ take(p, it.u); ev.push({ k: 'hun', id: p.id, it }); } }
  const c = give(G, p.id, Math.max(0, CFG.DRAW - p.late - (p.s.frz ? 1 : 0)) + (gk(p) === 'nek' && G.rnd() < .4 ? 1 : 0)); p.late = 0;
  ev.push({ k: 'turn', id: p.id, n: c });
  return ev;
}
function take(p, u){ const i = p.hand.findIndex(x => x.u === u); return i < 0 ? null : p.hand.splice(i, 1)[0]; }
// ツギハギの加護: 合体してできた物の攻と守 +1
const tsuUp = (it, on) => { if(on){ it.a = Math.min(CFG.CAP * 2, it.a + 1); it.g = Math.min(CFG.CAP * 2, it.g + 1); } return it; };
function doFuse(G, x, y){
  const p = P(G, G.cur); if(x === y || p.s.stk) return null;
  if(!p.hand.some(i => i.u === x) || !p.hand.some(i => i.u === y)) return null;
  const at = p.hand.findIndex(i => i.u === x), A = p.hand[at], B = p.hand.find(i => i.u === y);
  const it = fuse(A, B, G.uid++, { hot: G.hap === 'hot' });
  tsuUp(it, gk(p) === 'tsu');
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
  if(!all && !p.s.diz && !oth.includes(to)) return null;
  take(p, u); const dz = !all && p.s.diz ? 1 : 0; if(dz) to = oth[Math.floor(G.rnd() * oth.length)];
  const luck = gk(p) === 'gor' && G.rnd() < .15 ? 1 : 0;
  let pow = (it.a + lv(it, 'bst') * 6 + (gk(p) === 'hib' && it.el === 1 ? 4 : 0)) * gmbK(G, it) * (luck ? 1.5 : 1) * (p.s.jlt ? CFG.JLT : 1) * (all ? .6 + .1 * all : 1) * (G.hap === 'rage' ? 1.5 : 1);
  pow = Math.max(1, Math.round(pow));
  return { from: G.cur, it, pow, luck, dz, wave: (all ? oth : [to]).map(id => ({ id, pow })), seen: new Set(all ? oth : [to]), hop: 0, tot: 0 };
}
const maxG = p => CFG.GUARDS - (p.s.frz ? 1 : 0);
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
    const us = Array.from(new Set(defs.get(w.id) || [])).slice(0, maxG(p));
    const its = us.map(u => take(p, u)).filter(Boolean);
    const g = guardSum(G, its.map(it => [it, gmbK(G, it)]), W) + (gk(p) === 'shi' ? 1 : 0), left = Math.max(0, w.pow - g), blk = Math.min(w.pow, g);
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
      const cs = p.crs, it = W.it, re = reacts(it.el, p); p.crs = 0;
      let d = (left + cs) * (re ? CFG.REA : 1); if(p.shl){ d *= .5; e.fx.push(['shl', 1]); }
      e.d = hurt(p, d); if(cs) e.fx.push(['crs', cs]);
      if(re){ p.s[re] = 0; e.fx.push(['rea', elOf(re)]); }
      if(it.el && G.rnd() < CFG.EL_P){ sick(G, p, EL_ST[it.el]); e.fx.push([EL_ST[it.el], 1]); }
      const pn = 2 * lv(it, 'poi') + (gk(from) === 'num' && w.id !== W.from ? 1 : 0); if(pn){ p.poi = Math.min(CFG.POI_MAX, p.poi + pn); e.fx.push(['poi', p.poi]); }
      if(lv(it, 'crs')) p.crs += 4 * lv(it, 'crs');
      ['stk', 'diz', 'hun'].forEach(k => { if(lv(it, k)){ sick(G, p, k); e.fx.push([k, 1]); } });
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
  const ev = [], e = { k: 'eat', id: p.id, to, it, h: 0 }; ev.push(e);
  if(lv(it, 'cln')) cure(t);
  e.h = healP(t, (it.h * gmbK(G, it) + (to === p.id && gk(p) === 'man' ? 3 : 0)) * (G.hap === 'feast' ? 2 : 1));
  if(!lv(it, 'cln')){
    if(lv(it, 'poi')) t.poi = Math.min(CFG.POI_MAX, t.poi + 2 * lv(it, 'poi'));
    if(lv(it, 'crs')) t.crs += 4 * lv(it, 'crs');
    ['stk', 'diz', 'hun'].forEach(k => { if(lv(it, k)) sick(G, t, k); });
  }
  used(G, p.id, it, ev);
  return ev;
}
// ---------- お供え・神わざ ----------
const ofrVal = it => Math.min(CFG.OFR, it.n + lv(it, 'pry'));
function doOffer(G, u){
  const p = P(G, G.cur); if(p.gd < 0 || p.gg >= CFG.OFR) return null; const it = take(p, u); if(!it) return null;
  const n = Math.min(CFG.OFR - p.gg, ofrVal(it)); p.gg += n; return { n, full: p.gg >= CFG.OFR };
}
// 守れないダメージ(神わざ・守護神の気まぐれ)。sure = 属性の状態異常が必ず起きる
function zap(G, ev, f, id, d, e, sure){
  const t = P(G, id), re = reacts(e, t), x = { k: 'dmg', id, f, d: 0, fx: [] };
  x.d = hurt(t, d * (re ? CFG.REA : 1) * (t.shl ? .5 : 1)); if(t.shl) x.fx.push(['shl', 1]);
  if(re){ t.s[re] = 0; x.fx.push(['rea', elOf(re)]); }
  if(EL_ST[e] && (sure || G.rnd() < CFG.EL_P)){ sick(G, t, EL_ST[e]); x.fx.push([EL_ST[e], 1]); }
  ev.push(x); return x;
}
function doUlt(G, to){
  const p = P(G, G.cur); if(p.gd < 0 || p.gg < CFG.OFR) return null; const k = gk(p), oth = alive(G).filter(id => id !== p.id);
  if(GOD[p.gd].one && !oth.includes(to)) return null;
  p.gg = 0; const ev = [{ k: 'ult', id: p.id, gd: p.gd }];
  const el = (id, d, e) => zap(G, ev, p.id, id, d, e, 1);
  if(k === 'hib') oth.forEach(id => el(id, 6, 1));
  else if(k === 'shi') oth.forEach(id => el(id, 5, 2));
  else if(k === 'gor') el(to, 13, 3);
  else if(k === 'iwa'){ p.shl = 1; ev.push({ k: 'heal', id: p.id, h: healP(p, 4) }); }
  else if(k === 'man'){ cure(p); ev.push({ k: 'heal', id: p.id, h: healP(p, 12) }); }
  else if(k === 'nek') oth.forEach(id => { const t = P(G, id); if(t.hand.length){ const it = t.hand.splice(Math.floor(G.rnd() * t.hand.length), 1)[0]; if(p.hand.length < CFG.MAX) p.hand.push(it); ev.push({ k: 'dmg', id, f: p.id, d: 0, fx: [['stl', 1]] }); } });
  else if(k === 'tsu') p.hand.forEach(it => { it.a = Math.min(CFG.CAP * 2, it.a + 4); it.g = Math.min(CFG.CAP * 2, it.g + 4); });
  else if(k === 'num') oth.forEach(id => { const t = P(G, id), q = SK[Math.floor(G.rnd() * SK.length)]; t.poi = Math.min(CFG.POI_MAX, t.poi + 3); sick(G, t, q); ev.push({ k: 'dmg', id, f: p.id, d: 0, fx: [['poi', t.poi], [q, 1]] }); });
  const dead = bury(G); if(dead.length) ev.push({ k: 'dead', ids: dead });
  return ev;
}
// 守護神の気まぐれ: 持ち主の番の終わりに GA_P の確率で、勝手に攻撃か妨害をする(相手はランダム。守れない)
function godAct(G){
  const p = P(G, G.cur); if(!p || p.out || p.gd < 0 || over(G) || G.rnd() >= CFG.GA_P) return null;
  const k = gk(p), oth = () => alive(G).filter(id => id !== p.id && P(G, id).hp > 0), pick = l => l[Math.floor(G.rnd() * l.length)];
  let w = G.rnd() < .5 ? 0 : 1; const ev = [], bad = (id, fx) => ev.push({ k: 'dmg', id, f: p.id, d: 0, fx: [fx] });
  // 物をねらう妨害は、物を持っている人から選ぶ。だれもいなければ攻撃にする
  const has = oth().filter(id => P(G, id).hand.some(it => k !== 'man' || it.h > 0));
  if(w && ['iwa', 'man', 'nek'].includes(k) && !has.length) w = 0;
  if(w){
    const st = { hib: 'brn', shi: 'frz', gor: 'jlt', tsu: 'stk', num: 'diz' }[k];
    if(st){ const id = pick(oth()); sick(G, P(G, id), st); bad(id, [st, 1]); }
    else{
      const id = pick(has), t = P(G, id);
      if(k === 'man'){ take(t, t.hand.reduce((m, x) => x.h > m.h ? x : m).u); bad(id, ['nom', 1]); ev.push({ k: 'heal', id: p.id, h: healP(p, 3) }); }
      else{ const it = take(t, pick(t.hand).u); if(k === 'nek' && p.hand.length < CFG.MAX) p.hand.push(it); bad(id, [k === 'nek' ? 'stl' : 'brk', 1]); }
    }
  }else{
    const hit = (d, e) => { const l = oth(); return l.length ? zap(G, ev, p.id, pick(l), d, e) : null; };
    if(k === 'hib') hit(6, 1);
    else if(k === 'shi'){ const l = oth(), a = pick(l), b = pick(l.filter(x => x !== a)); [a, b].forEach(id => { if(id !== undefined) zap(G, ev, p.id, id, 2, 2); }); }
    else if(k === 'gor') hit(1 + Math.floor(G.rnd() * 10), 3);
    else if(k === 'iwa') hit(6, 0);
    else if(k === 'man') hit(5, 0);
    else if(k === 'nek') for(let i = 0; i < 2; i++) hit(2, 0);
    else if(k === 'tsu') for(let i = G.rnd() < .5 ? 1 : 2; i > 0; i--) hit(4, 0);
    else if(k === 'num'){ const x = hit(4, 0), t = x && P(G, x.id); if(t){ t.poi = Math.min(CFG.POI_MAX, t.poi + 2); x.fx.push(['poi', t.poi]); } }
  }
  ev.unshift({ k: 'gact', id: p.id, gd: p.gd, w });
  const dead = bury(G); if(dead.length) ev.push({ k: 'dead', ids: dead });
  return ev;
}
const doSeek = G => [{ k: 'seek', id: G.cur, n: give(G, G.cur, CFG.SEEK) }];

// =====================================================================
//  CPU の考え方(本人から見える情報だけで決める)
//  V = { me, hand, hap, pl: [{ id, hp, max, n, out, poi, crs, s, gd, gg }] }  hp は見えないとき -1
// =====================================================================
const atkVal = it => (it.a + 6 * lv(it, 'bst')) * (lv(it, 'gmb') ? 1 + .1 * lv(it, 'gmb') : 1) * (1 + .12 * lv(it, 'prc')) + 2.5 * lv(it, 'poi') + 2 * lv(it, 'stl') + 1.5 * lv(it, 'brk') + 2 * lv(it, 'crs') + .1 * it.a * lv(it, 'drn');
const useVal = it => Math.max(it.a, it.g, it.h) + it.tr.length;
function aiTurn(V, rnd, o){
  o = o || {};
  const me = V.pl.find(p => p.id === V.me), oth = V.pl.filter(p => !p.out && p.id !== V.me);
  const hand = V.hand, hpr = me.hp / me.max, m = oth.length, sum = it => (atkVal(it) + (it.el ? 1 + (me.gd >= 0 && gk(me) === 'hib' && it.el === 1 ? 4 : 0) : 0)) * (lv(it, 'aoe') ? (.6 + .1 * lv(it, 'aoe')) * Math.min(m, 3) : 1);
  // 守護神がいなければ、ツボはすぐ使う
  const pot = me.gd < 0 && !o.noGod && hand.find(it => lv(it, 'pot')); if(pot) return { a: 'pot', u: pot.u };
  // 神わざ: たまったら使う(回復の神わざは、へっているときだけ)
  if(me.gd >= 0 && me.gg >= CFG.OFR && !o.noGod){
    const k = gk(me), t = oth.map(p => ({ id: p.id, s: (p.hp >= 0 ? (p.hp <= 13 ? 20 + p.hp : 0) : 5) + rnd() * 5 })).sort((a, b) => b.s - a.s)[0];
    if(k === 'man' ? hpr < .6 && !me.s.brn : k === 'iwa' ? hpr < .85 : k === 'nek' ? hand.length <= CFG.MAX - Math.min(3, m) : k === 'tsu' ? hand.length >= 4 : true) return { a: 'ult', to: GOD[me.gd].one && t ? t.id : -1 };
  }
  // 回復
  const food = hand.filter(it => it.h >= 6 && (!me.s.brn || lv(it, 'cln')) && !['poi', 'crs', 'stk', 'diz', 'hun'].some(k => lv(it, k))).sort((a, b) => b.h - a.h)[0];
  if(food && me.hp >= 0 && (hpr < .35 || (hpr < .6 && food.h >= 14)) && rnd() < .8) return { a: 'eat', u: food.u, to: V.me };
  const best = hand.filter(it => it.a > 0).sort((a, b) => sum(b) - sum(a))[0];
  // 合体: 攻撃をのばせて、守りに使う物は残しておく
  // お供え: いらない物から
  if(me.gd >= 0 && me.gg < CFG.OFR && !o.noGod && hand.length > (o.ofKeep || 6)){
    const c = hand.filter(it => it !== best).map(it => ({ it, s: ofrVal(it) * 2.2 - useVal(it) })).sort((a, b) => b.s - a.s)[0];
    if(c && c.s > (o.of || -4)) return { a: 'of', u: c.it.u };
  }
  if(!me.s.stk && !o.noFuse && hand.length >= 4 && best){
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
  const t = oth.map(p => ({ id: p.id, s: rnd() * 14 + (p.hp >= 0 && p.hp <= best.a ? 12 : 0) + (9 - p.n) + (p.s && best.el && reacts(best.el, p) ? 8 : 0) + (p.hp >= 0 ? (1 - p.hp / p.max) * 5 : 0) })).sort((a, b) => b.s - a.s)[0];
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
    const cost = us.reduce((s, it) => s + 1.6 + useVal(it) * .22 + (me.gd < 0 && lv(it, 'pot') ? 8 : 0), 0), back = us.reduce((s, it) => s + 1.5 * lv(it, 'thn') + 1.5 * lv(it, 'ref'), 0);
    const s = -left * (left >= me.hp ? 5 : 1) - cost + back + rnd() * .5;
    if(s > best.s) best = { s, us: us.map(x => x.u) };
  };
  const mxg = maxG(me);
  for(let i = 0; i < c.length; i++){ ev([c[i]]); for(let j = i + 1; j < c.length; j++){ ev([c[i], c[j]]); if(mxg > 2) for(let l = j + 1; l < c.length; l++) ev([c[i], c[j], c[l]]); } }
  return best.us;
}
const viewOf = (G, id) => ({ me: id, hand: P(G, id).hand, hap: G.hap, pl: G.od.map(x => { const p = P(G, x); return { id: x, hp: G.hap === 'fog' && x !== id ? -1 : p.hp, max: p.max, n: p.hand.length, out: p.out, poi: p.poi, crs: p.crs, s: p.s, gd: p.gd, gg: p.gg }; }) });

const SIM = { newGame, P, alive, over, ranks, nextTurn, roundStart, turnStart, doFuse, atkStart, atkResolve, doEat, doSeek, aiTurn, aiGuard, viewOf, fuse, mk, nameOf, lv, BASE, NI, REC, RMAP, pk2, TR, TK, HAP, HK, CFG, give, guardSum, setGod, usePot, POT, turnEnd, doOffer, doUlt, godAct, ofrVal, GOD, ST, SK, EL_ST, reacts, beats };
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
const EK = ['hap', 'heat', 'dead', 'poi', 'turn', 'atk', 'hit', 'self', 'ret', 'eat', 'seek', 'fu', 'late', 'hun', 'of', 'ult', 'dmg', 'heal', 'pot', 'gact'];
const FXK = TK.concat(SK, ['shl', 'rea', 'nom']);
const packEv = e => { const o = Object.assign({}, e); if(o.it) o.it = pack(o.it); if(o.its) o.its = o.its.map(pack); return o; };
function readEv(e){
  if(!e || !EK.includes(e.k)) return null;
  const o = { k: e.k }, num = k => { if(int(e[k], -1, 9999)) o[k] = e[k]; };
  ['id', 'to', 'd', 'n', 'h', 'g', 'pow', 'back', 'all', 'luck', 'dz', 'full', 'f', 'w'].forEach(num);
  if(e.k === 'gact' && !int(e.w, 0, 1)) return null;
  if(e.k === 'ult' || e.k === 'pot' || e.k === 'gact'){ if(!int(e.gd, 0, GOD.length - 1)) return null; o.gd = e.gd; }
  if(e.k === 'hap'){ if(!HK.includes(e.h)) return null; o.h = e.h; }
  if(e.k === 'dead'){ if(!Array.isArray(e.ids) || !e.ids.every(isId)) return null; o.ids = e.ids.slice(0, 8); }
  else if(e.k !== 'hap' && e.k !== 'heat' && !isId(o.id)) return null;
  if(e.k === 'atk' || e.k === 'eat' || e.k === 'hun'){ o.it = unpack(e.it); if(!o.it) return null; }
  if(e.k === 'hit'){ o.its = items(e.its, CFG.GUARDS); if(!o.its) return null; }
  if(e.k === 'hit' || e.k === 'dmg') o.fx = (Array.isArray(e.fx) ? e.fx : []).filter(f => Array.isArray(f) && FXK.includes(f[0]) && int(f[1], 0, 999)).slice(0, 14);
  return o;
}
// ホストから届いた「いまの様子」を確かめて、使いやすい形にする(おかしければ null)
const PHS = ['intro', 'hap', 'turn', 'def', 'show', 'end'];
function readView(m){
  if(!m || m.t !== 'v' || !int(m.s, 1, 1e9) || !int(m.st, 0, 1e9) || !PHS.includes(m.ph) || !int(m.rd, 0, 999) || !int(m.fn, 0, 1e6)) return null;
  if(!Array.isArray(m.pl) || !m.pl.length || m.pl.length > 8) return null;
  const pl = m.pl.map(x => Array.isArray(x) && isId(x[0]) && int(x[1], -1, 999) && int(x[2], 1, 999) && int(x[3], 0, 99) && int(x[4], 0, 99) && int(x[5], 0, 999) && int(x[6], 0, 99) && int(x[7], 0, 9)
    && Array.isArray(x[8]) && x[8].length === SK.length && x[8].every(q => int(q, 0, 9)) && int(x[9], -1, GOD.length - 1) && int(x[10], 0, 99) && int(x[11], 0, 1)
    ? { id: x[0], hp: x[1], max: x[2], n: x[3], poi: x[4], crs: x[5], out: x[6], late: x[7], s: Object.fromEntries(SK.map((k, i) => [k, x[8][i]])), gd: x[9], gg: x[10], shl: x[11] } : null);
  const hand = items(m.hand, CFG.MAX); if(!pl.every(Boolean) || !hand) return null;
  const v = { s: m.s, st: m.st, ph: m.ph, rd: m.rd, fn: m.fn, hap: HK.includes(m.hap) ? m.hap : '', cur: isId(m.cur) ? m.cur : -1, ms: int(m.ms, 0, 6e5) ? m.ms : 0, mt: int(m.mt, 1, 6e5) ? m.mt : 1, ht: CFG.HOTS.includes(m.ht) ? m.ht : 0, hand, pl, atk: null, dn: Array.isArray(m.dn) ? m.dn.filter(isId).slice(0, 8) : [], ev: [], rk: null };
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
const fxText = ([k, v]) => k === 'rea' ? '✴️' + ST[EL_ST[v]].nm + 'と連鎖!' : k === 'shl' ? '岩のとびらで半分' : k === 'crs' ? '呪いで+' + v : k === 'poi' ? '毒' + v : k === 'drn' ? '吸血+' + v : k === 'nom' ? '食べ物を1つ食べられた' : k === 'stl' ? '1つぬすまれた' : k === 'brk' ? '1つこわされた' : ST[k] ? ST[k].ic + ST[k].nm : '';
// 出来事を文にする
function evText(e, nm){
  const N = id => nm(id);
  switch(e.k){
    case 'hap': return HAP[e.h].ic + ' ' + HAP[e.h].nm + ' — ' + HAP[e.h].d;
    case 'heat': return '🔥 炉の熱で、全員に ' + e.d + ' ダメージ';
    case 'dead': return '💀 ' + e.ids.map(N).join('・') + ' が脱落';
    case 'poi': return '☠️ ' + N(e.id) + ' は毒で ' + e.d + ' ダメージ';
    case 'turn': return '▶ ' + N(e.id) + ' の番' + (e.n ? '(' + e.n + 'つ拾った)' : '(拾えなかった)');
    case 'atk': return '⚔️ ' + N(e.id) + ' → ' + (e.all ? '全員' : N(e.to)) + ' : ' + nameOf(e.it) + '(威力 ' + e.pow + ')' + (e.luck ? ' 🐯加護で1.5倍!' : '') + (e.dz ? ' 😵めまいで相手はランダム!' : '');
    case 'hit': {
      const s = (e.its.length ? '🛡️ ' + e.its.map(nameOf).join('・') + ' で守り ' + e.g + ' → ' : '');
      const r = e.to !== undefined ? '残り ' + (e.pow - e.g) + ' を' + (e.to >= 0 ? ' ' + N(e.to) + ' に受け流した!' : 'かわした!') : e.d ? e.d + ' ダメージ' : '防ぎきった!';
      const f = e.fx.map(fxText);
      return N(e.id) + ' ' + s + r + (f.length ? '(' + f.join('・') + ')' : '') + (e.back ? ' / 攻撃した人に ' + e.back + ' 返した' : '');
    }
    case 'hun': return '🤤 ' + N(e.id) + ' ははらぺこで、' + nameOf(e.it) + ' を勝手に食べてしまった';
    case 'of': return '🙏 ' + N(e.id) + ' がお供えした(ゲージ +' + e.n + ')' + (e.full ? ' 神わざが使える!' : '');
    case 'gact': return GOD[e.gd].ic + ' ' + GOD[e.gd].nm + '(' + N(e.id) + 'の守護神)が勝手に「' + GOD[e.gd].mv[e.w][0] + '」!';
    case 'pot': return '🏺 ' + N(e.id) + ' がツボを使った! ' + GOD[e.gd].ic + GOD[e.gd].nm + ' がついた';
    case 'ult': return GOD[e.gd].ic + ' ' + N(e.id) + ' の神わざ「' + GOD[e.gd].wn + '」!';
    case 'dmg': return N(e.id) + (e.d ? ' に ' + e.d + ' ダメージ' + (e.fx.length ? '(' + e.fx.map(fxText).join('・') + ')' : '') : ' → ' + e.fx.map(fxText).join('・'));
    case 'heal': return '💚 ' + N(e.id) + ' のHP +' + e.h;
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
  '守護神: 「守護神のツボ」を使うと、' + GOD.length + '柱の中からランダムに1柱がつく(もう1つ使うと、別の守護神に変わる)。守護神がいる間は「加護」がいつも効く',
  '守護神は、持ち主の番の終わりに' + Math.round(CFG.GA_P * 100) + '%で勝手に動く。攻撃か妨害のどちらかを、ランダムな相手にする(持ち主には止められない。守りでも防げない)',
  'お供え: 守護神がいれば、自分の番に、いらない物を何回でもお供えできる(合体した物は、合体した数だけたまる)。ゲージが' + CFG.OFR + 'たまると「神わざ」が使える。ツボ・お供え・神わざでは番は終わらない',
  '合体のあと、「攻撃する」「食べる・食べさせる」「さがす(' + CFG.SEEK + 'つ拾う)」のどれか1つをすると、番が終わる。使った物はなくなる',
  '攻撃された人は、' + CFG.GUARDS + 'つまで出して守れる。攻撃の威力から、守りの合計を引いた分がダメージ',
  '属性は 火→氷→雷→火 の順に強い。守りの属性が負けていると守りは半分、勝っていると2倍',
  '属性攻撃: ダメージを与えると' + CFG.EL_P * 100 + '%で、火はやけど、氷はこごえ、雷はしびれにする。その状態の人に、ちがう属性でダメージを与えると「連鎖」でダメージ' + CFG.REA + '倍(その状態異常は消える)',
  '状態異常は8種類。毒と呪いのほかは、次の自分の番が終わるまで続く。「清め」のある物を食べると全部治る',
  '2周目から、周のはじめにハプニングが1つ起きる',
  '炉の熱: ホストが選んだ周(' + CFG.HOTS.filter(Boolean).join('・') + '周目、または「なし」)から、周のはじめに全員が' + CFG.HOT_D + 'ダメージ(1周ごとに' + CFG.HOT_D + 'ずつ増える)',
  '自分の番は' + CFG.TURN_MS / 1000 + '秒、守りは' + CFG.DEF_MS / 1000 + '秒まで。時間切れだと、番なら「さがす」、守りなら「そのまま受ける」になる',
  '武器・性質・状態異常・守護神・合体・ルールは、試合中いつでも「図鑑」で確認できる(図鑑を開いているあいだも時間は進む)'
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
  const T = [['rule', 'ルール'], ['item', 'アイテム'], ['tr', '性質'], ['st', '属性・状態異常'], ['god', '守護神'], ['mix', '合体しらべ'], ['rec', '特別レシピ'], ['hap', 'ハプニング']];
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
    rows(v.pl.map(p => { const s = []; if(p.poi) s.push('☠️毒' + p.poi + '(番のはじめに' + p.poi + 'ダメージ)'); if(p.crs) s.push('🕯️呪い(次に受けるダメージ+' + p.crs + ')'); SK.forEach(k => { if(p.s[k]) s.push(ST[k].ic + ST[k].nm + ': ' + ST[k].d); }); if(p.shl) s.push('🪨岩のとびら(攻撃と神わざのダメージ半分)'); if(p.gd >= 0 && !p.out) s.push(GOD[p.gd].ic + GOD[p.gd].nm + ' — 加護: ' + GOD[p.gd].p + ' / 神わざ ' + p.gg + '/' + CFG.OFR); if(p.late) s.push('🪨次に拾える数−' + p.late);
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
  }else if(bkTab === 'st'){
    sec('属性の相性'); rows([['🔥火 → ❄️氷 → ⚡雷 → 🔥火', '矢印の先に強い', '守りの属性が攻撃に負けている: 守りが半分', '守りの属性が攻撃に勝っている: 守りが2倍', 'どちらかに属性がない・同じ属性: そのまま']]);
    sec('属性攻撃'); note('属性のある攻撃でダメージを与えると、' + CFG.EL_P * 100 + '%で状態異常にする'); rows([1, 2, 3].map(e => [elName(e) + ' → ' + ST[EL_ST[e]].ic + ST[EL_ST[e]].nm, ST[EL_ST[e]].d]));
    sec('連鎖'); note('やけど・こごえ・しびれの人に、ちがう属性でダメージを与えると、ダメージが' + CFG.REA + '倍になる(その状態異常は消える)。守りきられたら起きない');
    sec('状態異常'); note('毒と呪いのほかは、次の自分の番が終わるまで続く。「清め」のある物を食べると全部治る');
    rows([['☠️ 毒', '番のはじめに毒の数だけダメージ。毒は1ずつへる(最大' + CFG.POI_MAX + ')'], ['🕯️ 呪い', '次に受ける攻撃のダメージが、呪いの数だけ増える']].concat(SK.map(k => [ST[k].ic + ' ' + ST[k].nm, ST[k].d])));
  }else if(bkTab === 'god'){
    note('「守護神のツボ」(🏺の性質がある物)を自分の番に使うと、ランダムに1柱がつく。ほかの人と同じ守護神になることもある。もう1つ使うと、別の守護神に変わる(ゲージはそのまま)。拾う物の約' + Math.round(CFG.POT_P * 100) + '%がツボ');
    note('持ち主の番の終わりに、' + Math.round(CFG.GA_P * 100) + '%で勝手に動いて、攻撃か妨害をする(半々)。相手はランダムで、選べない');
    note('お供え' + CFG.OFR + 'つ分でゲージがたまると、自分の番に神わざを使える。合体した物は、合体した数だけたまる。神わざや勝手な行動は、守りでは防げない。ツボとお供えに使った物の、ほかの性質は働かない');
    rows(GOD.map(g => [g.ic + ' ' + g.nm, '加護: ' + g.p, '勝手に攻撃「' + g.mv[0][0] + '」: ' + g.mv[0][1], '勝手に妨害「' + g.mv[1][0] + '」: ' + g.mv[1][1], '神わざ「' + g.wn + '」: ' + g.w]));
  }else if(bkTab === 'tr'){
    sec('性質'); note('1つの物に最大' + CFG.TR_MAX + '種類、Lvは' + CFG.LV_MAX + 'まで。同じ性質を合体させるとLvが足し算になる。4種類目からは消える(2つ目に選んだ物の性質が優先)');
    rows(TK.map(k => { const d = [1, 2, 3].map(TR[k].d), same = d[0] === d[2]; return [TR[k].ic + ' ' + TR[k].nm + '(' + TR[k].w + ')'].concat(same ? [d[0]] : d.map((t, i) => 'Lv' + (i + 1) + ': ' + t)); }));
  }else if(bkTab === 'mix'){
    note('2つ選ぶと、合体の結果が分かる。数字は「1つ目 + 2つ目の60%」、属性と性質は2つ目が優先');
    const sl = el('div', 'fg-slots');
    [0, 1].forEach(i => { const x = btn('fg-slot' + (bkSlot === i ? ' on' : ''), '', () => { bkSlot = i; drawBook(b); }); x.appendChild(el('small', '', (i + 1) + 'つ目')); if(bkPick[i]){ x.appendChild(icon(bkPick[i])); x.appendChild(el('b', '', nameOf(bkPick[i]))); } else x.appendChild(el('b', '', '下から選ぶ')); sl.appendChild(x); }); b.appendChild(sl);
    const [A, B] = bkPick, hot = !!(LIVE && LIVE.v() && LIVE.v().hap === 'hot');
    if(A && B){ sec('この順番' + (hot ? '(炉の暴走中: 攻2倍)' : '')); let s = el('div', 'cat-sec'); const tg = !!(LIVE && LIVE.tsu()), r = tsuUp(fuse(A, B, 0, { hot }), tg); s.appendChild(detail(r)); b.appendChild(s); const q = tsuUp(fuse(B, A, 0, { hot }), tg); if(r.b < NI || r.ad.length){ sec('順番を逆にすると'); s = el('div', 'cat-sec'); s.appendChild(detail(q)); b.appendChild(s); } else note('✨ 特別レシピ! 順番はどちらでも同じ'); }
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
  const live = { v: () => v, log, nm: id => E.nameOf(id), left: () => endAt - performance.now(), mine: () => ['turn', 'def'].includes(mode()) ? mode() : '', tsu: () => { const m = ME(); return !!m && gk(m) === 'tsu'; } };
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
    else if(e.k === 'pot'){ PF.slam(GOD[e.gd].nm, { color: 0xffd60a, size: 46 }); E.audio.beep(392, .1, .18); at(() => E.audio.beep(587, .1, .18), 130); at(() => E.audio.beep(880, .28, .2), 260); const t = tile(e.id); if(t) PF.pop(t, { color: 0xffd60a, power: 1.2, star: true }); }
    else if(e.k === 'gact'){ PF.slam(GOD[e.gd].mv[e.w][0], { color: e.w ? 0xc79bff : 0xff9a3c, size: 38 }); E.audio.beep(e.w ? 330 : 494, .1, .2); at(() => E.audio.beep(e.w ? 262 : 740, .18, .2), 120); const t = tile(e.id); if(t) PF.pop(t, { color: 0xffd60a, power: 1 }); }
    else if(e.k === 'ult'){ PF.slam(GOD[e.gd].wn, { color: 0xffd60a, size: 46 }); E.audio.beep(523, .12, .2); at(() => E.audio.beep(784, .12, .2), 110); at(() => E.audio.beep(1046, .3, .22), 220); E.vibrate([0, 80, 40, 160]); }
    else if(e.k === 'dmg') at(() => { const t = tile(e.id), o = e.f >= 0 && e.f !== e.id ? tile(e.f) : null; if(t && o) PF.streak(o, t, 0xffd60a); if(t) PF.hitEl(t, 0xffb02e, e.d ? Math.min(1, e.d / 12) : .3); if(e.d) E.audio.beep(170, .16, .22); if(e.id === E.myId) E.vibrate([0, 120]); }, 350);
    else if(e.k === 'of'){ E.audio.beep(e.full ? 1318 : 880, .16, .16); const t = tile(e.id); if(t) PF.pop(t, { color: 0xffd60a, power: e.full ? 1.2 : .5, star: true }); }
    else if(e.k === 'heal'){ E.audio.beep(988, .16, .16); const t = tile(e.id); if(t) PF.pop(t, { color: 0x30e0a1, power: 1 }); }
    else if(e.k === 'poi' || e.k === 'heat' || e.k === 'self' || e.k === 'hun') E.audio.beep(200, .15, .18);
  }

  function render(){
    $('fg-top').textContent = v.rd ? v.rd + '周目' : 'FORGE'; $('fg-hap').textContent = v.hap ? HAP[v.hap].ic + ' ' + HAP[v.hap].nm : '';
    // みんな
    const pb = $('fg-pl'), md = mode(); pb.textContent = '';
    v.pl.forEach(p => {
      const me = p.id === E.myId, can = aim && !p.out && (aim === 'eat' || !me);
      const t = btn('fg-p' + (me ? ' me' : '') + (p.out ? ' dead' : '') + (p.id === v.cur && !p.out ? ' cur' : '') + (v.ph === 'def' && v.atk && v.atk.w.some(w => w.id === p.id) ? ' tgt' : '') + (can ? ' can' : ''), '', () => { if(can && aim) act(aim, p.id); });
      t.dataset.id = p.id; t.appendChild(el('b', '', (p.gd >= 0 ? GOD[p.gd].ic : '') + E.nameOf(p.id)));
      const nv = el('span', 'v'); if(p.out) nv.textContent = '脱落'; else{ nv.appendChild(el('small', '', 'HP')); nv.appendChild(document.createTextNode(p.hp < 0 ? '?' : String(p.hp))); } t.appendChild(nv);
      const hp = el('span', 'hp'); hp.appendChild(el('i')); hp.firstElementChild.style.width = (p.hp < 0 ? 100 : Math.max(0, 100 * p.hp / p.max)) + '%'; if(p.hp >= 0 && p.hp / p.max < .35) hp.classList.add('low'); if(p.hp < 0) hp.classList.add('fog'); t.appendChild(hp);
      const nn = el('span', 'n'); if(!p.out){ if(p.gd >= 0) nn.appendChild(el('i', p.gg >= CFG.OFR ? 'full' : '', '●'.repeat(Math.min(CFG.OFR, p.gg)) + '○'.repeat(Math.max(0, CFG.OFR - p.gg)))); nn.appendChild(document.createTextNode('🎒' + p.n)); } t.appendChild(nn);
      const bad = SK.filter(k => p.s[k]).length + (p.poi ? 1 : 0) + (p.crs ? 1 : 0);
      t.appendChild(el('span', bad > 3 ? 's x' : 's', p.out ? '' : (p.poi ? '☠️' + p.poi : '') + (p.crs ? '🕯️' + p.crs : '') + SK.map(k => p.s[k] ? ST[k].ic : '').join('') + (p.shl ? '🪨' : '') + (v.dn.includes(p.id) && v.ph === 'def' ? '✓' : '')));
      pb.appendChild(t);
    });
    $('s-forge').classList.toggle('aim', !!aim); $('s-forge').classList.toggle('many', v.pl.length > 6); $('s-forge').classList.toggle('pick', md === 'turn'); stage(); panel(md); hand(md);
  }
  function stage(){
    const s = $('fg-stage'); s.textContent = '';
    const scene = v.ev.filter(x => x.st === v.st).map(x => x.e), big = (t, sub) => { s.appendChild(el('b', '', t)); if(sub) s.appendChild(el('p', '', sub)); };
    if(v.ph === 'intro') big('全員が鍛冶屋。何でも合体させて戦え!', '順番はランダム(上の左からの順)。炉の熱は' + (v.ht ? v.ht + '周目から' : 'なし'));
    else if(v.ph === 'def' && v.atk){
      const a = v.atk; s.appendChild(detail(a.it));
      big(E.nameOf(a.f) + ' → ' + a.w.map(w => E.nameOf(w.id)).join('・'), (a.hop ? '受け流された攻撃! ' : '') + '威力 ' + (a.w[0] ? a.w[0].pow : 0) + ' — 守りを選んでいるよ');
    }else if(v.ph === 'turn'){ big(v.cur === E.myId ? 'あなたの番!' : E.nameOf(v.cur) + ' の番…'); scene.filter(e => e.k !== 'turn').slice(scene.some(e => e.k === 'ult') ? -9 : -4).forEach(e => s.appendChild(el('p', '', evText(e, E.nameOf)))); }
    else if(v.ph === 'end') big('決着!');
    if(v.ph === 'def' && v.atk && !v.atk.hop) scene.filter(e => e.k === 'atk' && (e.luck || e.dz)).forEach(e => s.appendChild(el('p', 'me', e.dz ? '😵 めまいで相手はランダム!' : '🐯 加護で威力1.5倍!')));
    if(v.ph === 'hap' || v.ph === 'show' || v.ph === 'end') scene.slice(-9).forEach(e => { const p = el('p', e.k === 'dead' ? 'bad' : e.k === 'hap' || e.k === 'gact' ? 'hap' : '', evText(e, E.nameOf)); if((e.k === 'hit' || e.k === 'eat' || e.k === 'dmg') && (e.id === E.myId || e.to === E.myId)) p.classList.add('me'); s.appendChild(p); });
  }
  function act(a, to){ if(mode() !== 'turn') return; const no = a === 'seek' || a === 'ult', u = sel[0]; if(!no && !Number.isInteger(u)) return; sentKey = key(); aim = ''; E.audio.init(); E.vibrate(20); E.send({ t: 'act', st: v.st, a, u: no ? 0 : u, to: Number.isInteger(to) ? to : -1 }, true); render(); }
  function panel(md){
    const p = $('fg-panel'); p.textContent = ''; p.className = md;
    const its = sel.map(u => v.hand.find(i => i.u === u)).filter(Boolean), row = el('div', 'fg-btns');
    if(md === 'dead'){ p.appendChild(el('p', 'fg-hint', '脱落 — 観戦中(図鑑はいつでも見られるよ)')); return; }
    if(md === 'def'){
      const w = v.atk.w.find(x => x.id === E.myId), at = v.atk.it; let g = 0, luck = false;
      its.forEach(it => { g += it.g * elMul(at.el, it.el); if(lv(it, 'gmb')) luck = true; }); g = Math.round(g * (v.hap === 'rust' ? .5 : 1) * (1 - .3 * lv(at, 'prc')));
      const me = ME(), mx = maxG(me), re = reacts(at.el, me); if(gk(me) === 'shi') g++;
      const d = Math.max(0, w.pow - g), dd = d ? Math.round((d + me.crs) * (re ? CFG.REA : 1) * (me.shl ? .5 : 1)) : 0, why = !d ? '' : (me.crs ? '🕯️呪い+' + me.crs + ' ' : '') + (re ? '✴️' + ST[re].nm + 'と連鎖で' + CFG.REA + '倍 ' : '') + (me.shl ? '🪨半分 ' : '');
      const h = el('div', 'fg-calc'); [['威力', w.pow, ''], ['−', '', 'o'], ['守り', g, 'g'], ['=', '', 'o'], ['ダメージ', dd, dd >= me.hp ? 'bad' : dd ? 'a' : 'g']].forEach(([t, n, c]) => { const x = el('span', c); x.appendChild(el('small', '', t)); if(n !== '') x.appendChild(el('b', '', String(n))); h.appendChild(x); }); p.appendChild(h);
      p.appendChild(el('p', 'fg-hint', why + (its.length ? (luck ? '🎲 運まかせの物があるので、結果は変わるよ' : its.some(i => lv(i, 'par')) ? '💨 残ったダメージを受け流せるかも' : its.length >= mx ? '出せるのは' + mx + 'つまで' + (me.s.frz ? '(🥶こごえ中)' : '') : 'あと' + (mx - its.length) + 'つ出せるよ') : '守りに使う物を' + mx + 'つまで選んでね' + (me.s.frz ? '(🥶こごえ中)' : '')) + (dd >= me.hp ? '(このままだと脱落!)' : '')));
      const go = us => { if(mode() !== 'def') return; sentKey = key(); E.audio.init(); E.vibrate(20); E.send({ t: 'def', st: v.st, us }, true); render(); };
      const a = btn('btn main', 'これで守る', () => go(sel.slice(0, mx))); a.disabled = !its.length; row.appendChild(btn('btn', 'そのまま受ける', () => go([]))); row.appendChild(a); p.appendChild(row); return;
    }
    if(md === 'sent'){ p.appendChild(el('p', 'fg-hint', v.ph === 'def' ? 'ほかの人を待ってるよ…' : '…')); return; }
    const mine = md === 'turn';
    const me = ME();
    if(aim && (aim === 'ult' || its.length === 1)){
      p.appendChild(el('p', 'fg-hint', aim === 'ult' ? GOD[me.gd].ic + ' 神わざ「' + GOD[me.gd].wn + '」 — だれに?' : nameOf(its[0]) + (aim === 'eat' ? ' — だれに食べさせる?' : ' — だれを攻撃する?')));
      const g = el('div', 'fg-tg'); v.pl.filter(x => !x.out && (aim === 'eat' || x.id !== E.myId)).forEach(x => { const t = btn('', x.id === E.myId ? '自分' : E.nameOf(x.id), () => act(aim, x.id)); t.appendChild(el('small', '', 'HP ' + (x.hp < 0 ? '?' : x.hp))); g.appendChild(t); }); p.appendChild(g);
      row.appendChild(btn('btn', 'やめる', () => { aim = ''; render(); })); p.appendChild(row); return;
    }
    if(its.length === 2){
      const r = tsuUp(fuse(its[0], its[1], 0, { hot: v.hap === 'hot' }), live.tsu()), rec = r.b >= NI && its[0].n === 1 && its[1].n === 1;
      p.appendChild(el('p', 'fg-hint', (rec ? '✨特別レシピ! ' : '') + nameOf(its[0]) + ' + ' + nameOf(its[1]) + ' =')); p.appendChild(detail(r));
      if(!mine) p.appendChild(el('p', 'fg-hint', '下見中。自分の番に合体できるよ')); else if(me.s.stk) p.appendChild(el('p', 'fg-hint', '🕸️ ネバネバで、この番は合体できない!'));
      row.appendChild(btn('btn', '⇄ 順番を逆に', () => { sel.reverse(); render(); }));
      if(mine){ const f = btn('btn main', '🔨 合体する', () => { if(mode() !== 'turn' || wantNew) return; wantNew = new Set(v.hand.map(i => i.u)); E.audio.init(); E.vibrate([0, 30, 40, 50]); E.send({ t: 'fu', st: v.st, x: sel[0], y: sel[1] }, true); }); f.disabled = !!me.s.stk; row.appendChild(f); }
      p.appendChild(row); return;
    }
    if(its.length === 1) p.appendChild(detail(its[0])); else p.appendChild(el('p', 'fg-hint', mine ? 'アイテムを1つ選ぶと使える。2つ選ぶと合体!' : 'まっている間に、2つ選ぶと合体の下見ができるよ'));
    const bad = SK.filter(k => me.s[k]); if(!its.length && bad.length) p.appendChild(el('p', 'fg-hint warn2', bad.map(k => ST[k].ic + ST[k].nm + ': ' + ST[k].d).join(' / ')));
    if(!mine) return;
    if(!its.length && me.gd >= 0 && !bad.length) p.appendChild(el('p', 'fg-hint', GOD[me.gd].ic + GOD[me.gd].nm + ' の加護: ' + GOD[me.gd].p));
    // 神わざ: ゲージがたまっているときだけ出す
    const row2 = el('div', 'fg-btns'), pot = its.length === 1 && lv(its[0], 'pot');
    if(me.gd >= 0 && me.gg >= CFG.OFR) row2.appendChild(btn('btn god', GOD[me.gd].ic + ' ' + (pot ? '神わざ' : GOD[me.gd].wn), () => { const o = v.pl.filter(x => !x.out && x.id !== E.myId); if(GOD[me.gd].one && o.length > 1){ aim = 'ult'; render(); } else act('ult', GOD[me.gd].one && o[0] ? o[0].id : -1); }));
    if(its.length === 1){
      const it = its[0], oth = v.pl.filter(x => !x.out && x.id !== E.myId);
      const a = btn('btn main', me.s.diz && !lv(it, 'aoe') ? '😵 攻撃(ランダム)' : '⚔️ 攻撃', () => { if(lv(it, 'aoe') || me.s.diz) act('at', -1); else if(oth.length === 1) act('at', oth[0].id); else{ aim = 'at'; render(); } }); a.disabled = it.a <= 0;
      const h = btn('btn', '🍽️ 食べる', () => { aim = 'eat'; render(); }); h.disabled = it.h <= 0;
      if(me.gd >= 0){ const o = btn('btn', '🙏 お供え' + (me.gg < CFG.OFR ? '+' + Math.min(CFG.OFR - me.gg, ofrVal(it)) : ''), () => act('of')); o.disabled = me.gg >= CFG.OFR; row.appendChild(o); }
      if(pot) row2.appendChild(btn('btn god pot', '🏺 ツボを使う', () => act('pot')));
      row.appendChild(h); row2.appendChild(a);
    }
    row.insertBefore(btn('btn', '🔎 さがす(+' + CFG.SEEK + ')', () => act('seek')), row.firstChild); p.appendChild(row); if(row2.childNodes.length) p.appendChild(row2);
  }
  // 手持ちは 攻 → 守 → 癒 の順にならべる(見た目だけ)
  const main = it => it.a >= it.g && it.a >= it.h ? 'a' : it.g >= it.h ? 'g' : 'h', ORD = { a: 0, g: 1, h: 2 }, LB = { a: '攻', g: '守', h: '癒' };
  function hand(md){
    const b = $('fg-hand'); b.textContent = ''; if(md === 'dead') return;
    v.hand.slice().sort((x, y) => ORD[main(x)] - ORD[main(y)] || x[main(x)] - y[main(y)] || x.u - y.u).forEach(it => {
      const k = sel.indexOf(it.u), c = btn('fg-c' + (k >= 0 ? ' on' : '') + (it.el ? ' e' + it.el : '') + (it.b >= NI ? ' rec' : ''), '', () => {
        const m2 = mode(); if(m2 === 'sent') return; const i = sel.indexOf(it.u); aim = '';
        if(i >= 0) sel.splice(i, 1); else if(m2 === 'def'){ if(sel.length < maxG(ME())) sel.push(it.u); } else { if(sel.length >= 2) sel = []; sel.push(it.u); }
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
      const m = { t: 'v', s: H.s, st: H.st, ph: H.ph, rd: G.rd, hap: G.hap, ht: G.hot, cur: G.cur < 0 ? undefined : G.cur, ms, mt: H.mt, fn: H.fn, hand: me ? me.hand.map(pack) : [], ev,
        pl: G.od.map(x => { const p = G.P.get(x); return [x, G.hap === 'fog' && x !== id && !p.out && H.ph !== 'end' ? -1 : p.hp, p.max, p.hand.length, p.poi, p.crs, p.out, p.late, SK.map(k => p.s[k]), p.gd, p.gg, p.shl]; }) };
      if(H.W && H.ph === 'def'){ m.atk = { f: H.W.from, it: pack(H.W.it), w: H.W.wave.map(w => [w.id, w.pow]), hop: H.W.hop }; m.dn = Array.from(H.defs.keys()); }
      if(H.rk) m.rk = H.rk;
      E.hostSend(id, m, true);
    });
  }
  // ロビーで選んだ「炉の熱」
  const readHot = () => { const b = document.querySelector('#l-forge button[data-r].on'), x = b ? parseInt(b.dataset.r, 10) : CFG.HOT_R; return CFG.HOTS.includes(x) ? x : CFG.HOT_R; };
  function hostStart(){
    stopHost(); Object.assign(H, { st: 0, s: 0, fn: 0, W: null, ev: [], en: 0, rk: null, ga: 0 }); H.defs = new Map();
    H.G = newGame(E.players().map(p => p.id), rndF, readHot()); phase('intro', CFG.FIRST_MS, advance); push();
  }
  function finish(){ if(H.ph === 'end') return; H.rk = ranks(H.G); H.W = null; H.G.cur = -1; phase('end', 1500, null); push(); }
  function advance(){
    const G = H.G; H.W = null; if(over(G)){ finish(); return; }
    // 番の終わりに1回だけ、守護神が勝手に動くことがある
    if(!H.ga){ H.ga = 1; const ev = godAct(G); if(ev){ phase('show', CFG.GA_MS + 400 * Math.min(3, ev.length - 2), advance); note(ev); push(); return; } }
    H.ga = 0; turnEnd(G);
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
    if(first) note([{ k: 'atk', id: W.from, to: W.wave[0].id, all: W.wave.length > 1 ? 1 : 0, it: W.it, pow: W.pow, luck: W.luck, dz: W.dz }]); push();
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
        else if(m.a === 'pot' && int(m.u, 1, 1e6)){ const r = usePot(G, m.u); if(r){ H.fn++; note([{ k: 'pot', id, gd: r.gd }]); push(); } }
        else if(m.a === 'of' && int(m.u, 1, 1e6)){ const r = doOffer(G, m.u); if(r){ H.fn++; note([{ k: 'of', id, n: r.n, full: r.full ? 1 : 0 }]); push(); } }
        else if(m.a === 'ult' && int(m.to, -1, 99)){ const ev = doUlt(G, m.to); if(ev){ if(over(G)){ phase('show', CFG.SHOW_MS, advance); note(ev); push(); } else{ H.fn++; note(ev); push(); } } }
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
