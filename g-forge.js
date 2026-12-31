/* FORGE — 武器と守護神で戦う、鍛冶屋(かじや)のバトル(ホストが審判)
 *
 * 流れ
 *  1. 全員がカードを7枚持ってスタート。順番に「自分の番」が回ってくる(時間制限はない)
 *  2. 自分の番に使えるカードは1枚だけ。「攻撃する」「食べる・食べさせる」「わざを使う」「すてる」のどれか1つをして、番が終わる
 *  3. 攻撃された人は、カードを何枚でも出して守れる(状態異常のときは1枚だけ)
 *     カードは、使った分だけ引く。うばわれた分・こわされた分は引けない
 *  4. 全員が1回ずつ動くごとに、ハプニングが1つ起きる
 *  5. HPが0になったら脱落。最後まで残った人の勝ち
 *
 * カードは「攻・守・癒」の数字を持つ(0 の使い方はできない)。わざカードは数字を持たない。
 *
 * 公平さ: 手札はホストと本人のスマホだけが知っている。ほかの人には「何枚持っているか」だけを送る。
 */
(function(){
'use strict';
window.NomiGames = window.NomiGames || {};

const CFG = {
  HAND: 7, MAX: 10,
  CAP: 99, POI_MAX: 6,
  EL_P: .7, JLT: .7, POT_P: .06, RARE_P: .08, TRK_P: .1, GA_P: .6,        // 属性の状態異常が起きる確率 / しびれの威力 / 引いたカードが守護神のツボになる確率 / レアなカードになる確率 / わざカードになる確率 / 守護神が勝手に動く確率
  HP: { 2: 44, 3: 34, 4: 26, 5: 23, 6: 20, 7: 18, 8: 17 },
  HOT_R: 7, HOTS: [0, 3, 5, 7, 10], HOT_D: 3,             // 炉の熱: HOTS の中からホストが選んだ周(0=なし。はじめは HOT_R)から、周のはじめに全員がダメージ(1周ごとに3ずつ増える)
  HAP_MS: 3600, SHOW_MS: 3400, FIRST_MS: 2600, GA_MS: 2800
};

// ---------------- 属性: 火 → 氷 → 雷 → 火 の順に強い ----------------
const EL = ['', '火', '氷', '雷'], EL_IC = ['', '🔥', '❄️', '⚡'];
const beats = (a, b) => a > 0 && b > 0 && (a % 3) + 1 === b;     // a が b に強い

// ---------------- 状態異常 ----------------
// 毒と呪いは数で持つ。ほかは「次の自分の番が終わるまで」続く
const ST = {
  brn: { nm: 'やけど', ic: '🥵', d: 'HPが回復しない(食べても、吸血でも)' },
  frz: { nm: 'こごえ', ic: '🥶', d: '守りの数字が半分になる' },
  jlt: { nm: 'しびれ', ic: '😖', d: '自分の攻撃の威力が' + Math.round((1 - CFG.JLT) * 100) + '%下がる' },
  diz: { nm: 'めまい', ic: '😵', d: '攻撃する相手を選べず、ランダムになる' },
  hun: { nm: 'はらぺこ', ic: '🤤', d: '番のはじめに、手札でいちばん癒が高いカードを勝手に食べてしまう(HPは回復しない)' }
};
const SK = Object.keys(ST);
const EL_ST = ['', 'brn', 'frz', 'jlt'];                       // 属性の攻撃でなることがある状態異常
const noSt = () => ({ brn: 0, frz: 0, jlt: 0, diz: 0, hun: 0 });

// ---------------- 性質: l は強さ(1〜3)。レアな物には2や3がある ----------------
const TR = {
  poi: { nm: '毒', ic: '☠️', w: '攻・癒', d: l => 'ダメージを与えると(または食べさせると)、相手に毒 ' + 2 * l + '。毒の人は自分の番のはじめに毒の数だけダメージを受け、毒は1ずつへる(最大' + CFG.POI_MAX + ')' },
  drn: { nm: '吸血', ic: '🩸', w: '攻', d: l => '与えたダメージの ' + 30 * l + '% だけ自分のHPが回復' },
  prc: { nm: '貫通', ic: '🎯', w: '攻', d: l => '相手の守りを ' + 30 * l + '% 無視する' },
  aoe: { nm: '全体', ic: '🌐', w: '攻', d: l => '自分以外の全員を同時に攻撃。ただし威力は ' + (60 + 10 * l) + '%' },
  bst: { nm: '爆発', ic: '💥', w: '攻', d: l => '威力 +' + 6 * l + '。かわりに自分も ' + 2 * l + ' ダメージ' },
  stl: { nm: 'ぬすむ', ic: '🫳', w: '攻', d: l => 'ダメージを与えると、相手のカードをランダムに ' + l + '枚 うばう' },
  brk: { nm: 'こわす', ic: '🔩', w: '攻', d: l => 'ダメージを与えると、相手のカードをランダムに ' + l + '枚 こわす' },
  crs: { nm: '呪い', ic: '🕯️', w: '攻・癒', d: l => 'ダメージを与えると(または食べさせると)、相手が次に受けるダメージ +' + 4 * l },
  diz: { nm: 'ぐるぐる', ic: '😵', w: '攻・癒', d: () => 'ダメージを与えると(または食べさせると)、相手をめまい(攻撃の相手がランダム)にする' },
  hun: { nm: '腹ぺこ', ic: '🤤', w: '攻・癒', d: () => 'ダメージを与えると(または食べさせると)、相手をはらぺこ(食べ物を勝手に食べてしまう)にする' },
  rob: { nm: 'うばう', ic: '🧤', w: 'わざ', d: l => '相手を1人選んで、カードをランダムに ' + l + '枚 うばう(守れない)' },
  tax: { nm: 'みんなからうばう', ic: '🐙', w: 'わざ', d: l => '自分以外の全員から、カードをランダムに ' + l + '枚ずつ うばう(守れない)' },
  dis: { nm: 'すてさせる', ic: '🧹', w: 'わざ', d: l => '相手を1人選んで、カードをランダムに ' + l + '枚 すてさせる(守れない)' },
  swp: { nm: 'とりかえっこ', ic: '🔄', w: 'わざ', d: () => '相手を1人選んで、おたがいの手札を全部とりかえる(守れない)' },
  pot: { nm: 'ツボ', ic: '🏺', w: 'わざ', d: () => '使うと、ランダムな守護神が1柱つく' },
  par: { nm: '受け流し', ic: '💨', w: '守', d: l => '守るとき ' + [60, 80, 100][l - 1] + '% で、残ったダメージをほかのだれか(攻撃した人もふくむ)にそのまま流す' },
  ref: { nm: 'はね返し', ic: '🪞', w: '守', d: l => '守って防いだ分の ' + 35 * l + '% を、攻撃した人に返す' },
  thn: { nm: 'トゲ', ic: '📌', w: '守', d: l => '守りに使うと、攻撃した人に ' + 3 * l + ' ダメージ' },
  gmb: { nm: '運まかせ', ic: '🎲', w: '全部', d: l => '使うたびに数字が ' + [0, .3, .6][l - 1] + '〜' + [2.2, 2.4, 2.6][l - 1] + '倍 に変わる' },
  ret: { nm: 'もどる', ic: '🔁', w: '全部', d: l => '使ったあと ' + 30 * l + '% で手札にもどってくる(もどったときは、かわりのカードを引かない)' },
  lck: { nm: '幸運', ic: '🍀', w: '全部', d: l => '使うと、カードを ' + l + '枚 多く引く' },
  cln: { nm: '清め', ic: '✨', w: '癒', d: () => '食べると、状態異常が全部消える' }
};
const TK = Object.keys(TR);

// ---------------- カード: [絵, 名前, 攻, 守, 癒, 属性, 性質] ----------------
// ほとんどのカードは、得意なことだけができる(0 の使い方はできない)。守りは何枚でも出せるので、守の数字をあちこちに付けるとダメージが通らなくなる
const ITEMS = [
  // 武器
  ['🗡️', '見習いの剣', 8, 0, 0, 0, ''], ['⚔️', '岩切りの大剣', 12, 0, 0, 0, ''],
  ['🔱', 'ねじれ槍', 7, 0, 0, 0, 'prc'], ['🪓', '木こりのオノ', 10, 0, 0, 0, ''],
  ['🏹', 'かんな弓', 7, 0, 0, 0, 'prc'], ['🔨', '鍛冶ハンマー', 9, 0, 0, 0, ''],
  ['⛓️', 'くさり鎌', 6, 0, 0, 0, 'stl'], ['🪃', 'もどり刃', 6, 0, 0, 0, 'ret'],
  ['🔪', '研ぎすぎた包丁', 9, 0, 0, 0, ''], ['💣', 'まるいバクダン', 8, 0, 0, 0, 'bst'],
  ['🎆', '花火の筒', 8, 0, 0, 1, 'aoe'], ['⛏️', 'ツルハシ', 7, 0, 0, 0, 'brk'],
  ['🪝', 'つり針', 5, 0, 0, 0, 'stl'], ['🎲', '鉄のサイコロ', 7, 4, 0, 0, 'gmb'],
  // 守り
  ['🛡️', '樽ぶたの盾', 0, 8, 0, 0, ''], ['🪖', '鉄かぶと', 0, 6, 0, 0, ''],
  ['🍳', '鉄なべ', 5, 5, 0, 1, ''], ['☂️', '骨太の雨がさ', 0, 3, 0, 0, 'par'],
  ['🪞', '手かがみ', 0, 5, 0, 0, 'ref'], ['🌵', 'サボテン', 3, 4, 0, 0, 'thn'],
  ['🧱', '耐火レンガ', 5, 7, 0, 0, ''], ['🥾', '作業ぐつ', 4, 5, 0, 0, ''],
  ['🧣', '毛糸のマフラー', 0, 4, 4, 1, ''], ['🐢', 'カメのこうら', 0, 9, 0, 0, ''],
  ['🚪', '工房のとびら', 0, 9, 0, 0, ''], ['🔒', '南京錠', 0, 6, 0, 0, ''],
  ['🎈', 'ふうせん', 0, 3, 0, 0, 'par'], ['🧼', 'せっけん', 0, 3, 3, 0, 'cln'],
  // 食べ物・薬
  ['🍞', '丸パン', 0, 0, 8, 0, ''], ['🍖', '骨つき肉', 0, 0, 10, 0, ''],
  ['🌿', '薬草', 0, 0, 7, 0, 'cln'], ['🍯', 'はちみつ', 0, 0, 9, 0, ''],
  ['🍄', 'まだらキノコ', 4, 0, 3, 0, 'poi'], ['🌶️', '火吹きトウガラシ', 6, 0, 0, 1, ''],
  ['🍧', 'かき氷', 0, 0, 7, 2, ''], ['🥤', 'シュワシュワ水', 0, 0, 7, 3, ''],
  ['🧪', 'なぞの薬', 0, 0, 9, 0, 'gmb'], ['♨️', '温泉のもと', 0, 0, 9, 1, ''],
  ['🥚', '大きなたまご', 0, 0, 4, 0, 'lck'], ['🧄', 'ニンニク', 4, 0, 4, 0, 'crs'],
  ['🍵', 'にがいお茶', 0, 0, 6, 0, 'cln'],
  // 火・氷・雷
  ['🔥', 'たいまつ', 8, 0, 0, 1, ''], ['🧊', '氷のかたまり', 6, 5, 0, 2, ''],
  ['⚡', 'カミナリ石', 8, 0, 0, 3, ''], ['🌋', 'ひとかけの溶岩', 11, 0, 0, 1, ''],
  ['⛄', '雪だるま', 0, 7, 0, 2, ''], ['🔋', '大きな電池', 5, 4, 0, 3, ''],
  ['🧲', '磁石', 4, 3, 0, 3, 'stl'], ['🌨️', 'びんづめの吹雪', 7, 0, 0, 2, 'aoe'],
  // へんな物
  ['🍀', '四つ葉', 0, 2, 3, 0, 'lck'], ['💀', 'しゃべるドクロ', 6, 0, 0, 0, 'crs'],
  ['🦇', 'コウモリ', 7, 0, 0, 0, 'drn'], ['🕸️', 'クモの巣', 0, 7, 0, 0, ''],
  ['📯', '大音量のラッパ', 7, 0, 0, 0, 'aoe'], ['📕', '分厚い本', 5, 5, 0, 0, ''],
  ['💎', '原石', 6, 5, 4, 0, ''], ['🪨', '石ころ', 4, 3, 0, 0, ''],
  ['🦆', 'アヒル', 3, 3, 3, 0, 'lck'], ['🧻', 'トイレの紙', 0, 3, 2, 0, 'ret'],
  ['🐝', 'ハチの巣', 5, 0, 0, 0, 'poi'],
  ['☄️', '火の玉', 9, 0, 0, 1, ''], ['🚂', '小さな蒸気機関', 6, 6, 0, 1, ''],
  ['🐟', '凍った魚', 9, 0, 0, 2, ''], ['🐧', '見習いペンギン', 4, 5, 0, 2, ''],
  ['⛈️', 'つかまえた雷雲', 9, 0, 0, 3, ''], ['📡', '避雷アンテナ', 0, 7, 0, 3, ''],
  ['🍭', 'ぐるぐるアメ', 4, 0, 5, 0, 'diz'], ['🧭', '壊れた羅針盤', 7, 0, 0, 0, 'diz'],
  ['🍱', '空っぽの弁当箱', 5, 4, 0, 0, 'hun'], ['⏰', '腹時計', 7, 0, 0, 0, 'hun'],
  ['🔔', '金の鈴', 0, 6, 0, 0, ''], ['🍡', 'くしだんご', 0, 0, 9, 0, ''],
  // わざカード(攻・守・癒はない)。ここから後ろは、わざカードだけを置く。守護神のツボは、必ずいちばん最後
  ['🧤', 'すばやい手ぶくろ', 0, 0, 0, 0, 'rob:2'], ['🧹', 'おそうじロボ', 0, 0, 0, 0, 'dis:3'], ['📦', 'とりかえっこの箱', 0, 0, 0, 0, 'swp'],
  ['🏺', '守護神のツボ', 0, 0, 0, 0, 'pot']
];
const NI = ITEMS.length, POT = NI - 1, NT = ITEMS.findIndex(x => x[6].startsWith('rob'));     // NT: わざカードの始まり
// ---------------- レアなカード(たまに引ける、強いカード) ----------------
const RARE = [
  ['🌟', '鍛えぬいた名剣', 20, 0, 0, 0, 'prc'], ['🥘', '工房の目玉焼き', 0, 0, 20, 1, 'lck'],
  ['🍔', '山もりバーガー', 0, 0, 24, 0, ''], ['🎇', '夜空の大輪', 18, 0, 0, 1, 'aoe bst'],
  ['🍲', '冷やし激辛なべ', 12, 0, 14, 2, 'gmb'], ['🛰️', '電磁とばし機', 18, 0, 0, 3, 'prc stl'],
  ['🫕', 'ぐつぐつ毒なべ', 13, 0, 0, 0, 'poi:3'], ['🌑', '月のない夜', 15, 0, 0, 0, 'drn:2 crs'],
  ['🏔️', '歩く雪山', 14, 15, 0, 2, ''], ['🎰', '大当たりの輪', 14, 10, 10, 0, 'gmb:2 lck:2'],
  ['🐥', '黄金アヒル', 13, 11, 13, 0, 'lck:2'], ['🗿', '物知りの石', 0, 15, 0, 0, 'ref:2'],
  ['📜', '清めの巻物', 0, 9, 14, 0, 'cln ret'], ['👑', '女王バチの怒り', 13, 0, 8, 0, 'poi:2 aoe'],
  ['🥁', 'カミナリ太鼓', 17, 0, 0, 3, 'aoe:2'], ['🔮', 'うつし身の大鏡', 0, 15, 0, 0, 'ref:3'],
  ['🦔', 'トゲ山ガメ', 0, 17, 0, 0, 'thn:3'], ['🏮', 'ぽかぽか宿', 0, 10, 20, 1, 'cln'],
  ['⛰️', 'ただの大きな石', 14, 12, 0, 0, ''], ['🛸', '空とぶバクダン', 17, 0, 0, 0, 'bst:2 prc:2'],
  ['🕳️', '開かずの間', 0, 16, 0, 0, 'brk'], ['🎣', 'アヒル釣り名人', 12, 0, 0, 0, 'stl:2 lck'],
  ['🪁', '風まかせのタコ', 0, 10, 0, 0, 'par:3'], ['🌀', '終わらない紙ふぶき', 11, 8, 0, 0, 'ret:3'],
  ['🌪️', '大まわりの渦', 16, 0, 0, 0, 'diz aoe'], ['👹', '底なしの胃袋', 16, 9, 0, 0, 'hun drn:2'],
  ['🌩️', '雷の通り道', 19, 0, 0, 3, 'prc'], ['🍣', 'ペンギンのごちそう', 0, 0, 18, 2, ''],
  ['🚀', '空へ行く機関車', 20, 0, 0, 1, 'bst'], ['🎐', 'お祭りのやぐら', 9, 8, 13, 0, 'lck:2'],
  ['🦝', 'どろぼうダヌキ', 0, 0, 0, 0, 'rob:4'], ['🐙', '八本足のスリ', 0, 0, 0, 0, 'tax']
];
const trOf = s => (s ? s.split(' ') : []).map(x => { const [k, l] = x.split(':'); return [k, l ? +l : 1]; });
// 全部のカードの一覧。はじめがふつうのカードとわざカード(NI こ)、そのあとがレアなカード
const BASE = ITEMS.concat(RARE).map(x => ({ ic: x[0], nm: x[1], a: x[2], g: x[3], h: x[4], el: x[5], tr: trOf(x[6]) }));

// ---------------- 守護神: p = 加護(いつも効く)、mv = 勝手にする [攻撃, 妨害] ----------------
const GOD = [
  { k: 'hib', ic: '🐗', nm: 'ヒバナ丸', p: '火の攻撃の威力 +4',
    mv: [['火の粉ダッシュ', 'だれか1人に火の6ダメージ'], ['すすだらけ', 'だれか1人をやけどにする']] },
  { k: 'shi', ic: '🦢', nm: 'シモヨ', p: '攻撃されたとき、いつも守り +1(何も出さなくても)',
    mv: [['つめたい羽ばたき', 'だれか2人に氷の3ダメージ'], ['床をツルツルに', 'だれか1人をこごえにする']] },
  { k: 'gor', ic: '🐯', nm: 'ゴロゾウ', p: '攻撃するとき、15%で威力が1.5倍',
    mv: [['寝言の雷', 'だれか1人に雷の1〜10ダメージ(ランダム)'], ['おどかしゴロゴロ', 'だれか1人をしびれにする']] },
  { k: 'iwa', ic: '🦏', nm: 'イワオ', p: 'ついている間、HPと最大HP +4',
    mv: [['ずつき', 'だれか1人に6ダメージ'], ['うっかりふんづけ', 'だれか1人のカードを1枚こわす']] },
  { k: 'man', ic: '🐷', nm: 'マンプク', p: '自分で食べたときの回復 +3',
    mv: [['おなかアタック', 'だれか1人に5ダメージ'], ['つまみ食い', 'だれか1人の、癒がいちばん高いカードを食べて、持ち主のHPを3回復']] },
  { k: 'nek', ic: '🐱', nm: 'ネコババ', p: '番のはじめに、カードを1枚引く',
    mv: [['ひっかき二連発', '2ダメージを2回(1回ごとに相手はランダム)'], ['ちょろまかし', 'だれか1人からカードを1枚うばって、持ち主にわたす']] },
  { k: 'tsu', ic: '🐿️', nm: 'ツギハギ', p: '引いたカードの、攻と守が +1',
    mv: [['どんぐり投げ', '4ダメージを1〜2回(1回ごとに相手はランダム)'], ['木の実をかくす', 'だれか1人をはらぺこにする']] },
  { k: 'num', ic: '🐸', nm: 'ヌマコ', p: '攻撃でダメージを与えると、毒も1つく',
    mv: [['ベロでペチン', 'だれか1人に4ダメージと、毒2'], ['ぐるぐるにらみ', 'だれか1人をめまいにする']] }
];
const gk = p => p.gd >= 0 ? GOD[p.gd].k : '';

// ---------------- ハプニング ----------------
const HAP = {
  fog:  { nm: '煙もうもう', ic: '🌫️', d: 'この周は、ほかの人のHPが見えない' },
  rain: { nm: '素材の雨', ic: '🌠', d: '全員がカードを2枚引く' },
  wind: { nm: 'いたずらな風', ic: '🍃', d: '手札を全部、次の順番の人にわたす' },
  rust: { nm: 'サビの雨', ic: '🌧️', d: 'この周は、守りの数字が半分になる' },
  feast:{ nm: 'ごちそうの日', ic: '🍽️', d: 'この周は、食べたときの回復が2倍になる' },
  rage: { nm: 'カッカする日', ic: '😤', d: 'この周は、攻撃の威力が1.5倍になる' }
};
const HK = Object.keys(HAP);

// =====================================================================
//  ゲームの中身(画面も通信も使わない。ホスト・CPU・図鑑・シミュレーションが同じものを使う)
//  it = { u: 番号, b: BASE の何番目か, a, g, h, el, tr: [[性質, 強さ]…] }
// =====================================================================
const mk = (u, b) => { const t = BASE[b]; return { u, b, a: t.a, g: t.g, h: t.h, el: t.el, tr: t.tr }; };
const lv = (it, k) => { const t = it.tr.find(x => x[0] === k); return t ? t[1] : 0; };
const nameOf = it => BASE[it.b].nm;
const isRare = it => it.b >= NI;
const plus = (it, n) => { if(it.a) it.a = Math.min(CFG.CAP, it.a + n); if(it.g) it.g = Math.min(CFG.CAP, it.g + n); };
const isTrick = it => ['rob', 'tax', 'dis', 'swp', 'pot'].some(k => lv(it, k));
// 状態異常が1つでもあるか(あると、守りに出せるのは1枚だけ)
const isSick = p => p.poi > 0 || p.crs > 0 || SK.some(k => p.s[k] > 0);
const guardMax = p => isSick(p) ? 1 : CFG.MAX;
// 守りの数字が、相手の属性でどう変わるか
const elMul = (atkEl, gEl) => beats(atkEl, gEl) ? .5 : beats(gEl, atkEl) ? 2 : 1;

// 守護神がつく(すでにいれば、前の守護神とこうたい)。イワオは、ついている間だけHPと最大HPが多い
function setGod(p, g){
  if(gk(p) === 'iwa'){ p.max -= 4; p.hp = Math.min(p.hp, p.max); }
  p.gd = g; if(gk(p) === 'iwa'){ p.max += 4; p.hp += 4; }
}
// 相手のカードをランダムに n枚 とる。to があれば to の手札に入れる(手札がいっぱいになったら、そこまで)
function grab(G, t, n, to){
  let c = 0; for(; c < n && t.hand.length && (!to || to.hand.length < CFG.MAX); c++){ const it = t.hand.splice(Math.floor(G.rnd() * t.hand.length), 1)[0]; if(to) to.hand.push(it); }
  return c;
}
// わざカードを使う
function doTrick(G, u, to){
  const p = P(G, G.cur), it = p.hand.find(x => x.u === u); if(!it || !isTrick(it)) return null;
  const ev = [], oth = alive(G).filter(id => id !== p.id), t = oth.includes(to) ? P(G, to) : null;
  if(lv(it, 'pot')){         // いまの守護神のほかから、ランダムに1柱
    take(p, u); const c = GOD.map((x, i) => i).filter(i => i !== p.gd), g = c[Math.floor(G.rnd() * c.length)]; setGod(p, g); ev.push({ k: 'pot', id: p.id, gd: g });
  }else if(lv(it, 'tax')){
    if(!oth.some(id => P(G, id).hand.length)) return null;
    take(p, u); let n = 0; oth.forEach(id => { n += grab(G, P(G, id), lv(it, 'tax'), p); }); ev.push({ k: 'use', id: p.id, to: -1, it, n });
  }else{
    if(!t || (!lv(it, 'swp') && !t.hand.length)) return null;
    take(p, u); let n = 0;
    if(lv(it, 'swp')){ const h = p.hand; p.hand = t.hand; t.hand = h; } else n = lv(it, 'rob') ? grab(G, t, lv(it, 'rob'), p) : grab(G, t, lv(it, 'dis'), null);
    ev.push({ k: 'use', id: p.id, to, it, n });
  }
  used(G, p.id, it, ev); return ev;
}
// hot: 炉の熱が始まる周(0 = なし)
function newGame(ids, rnd, hot){
  const n = ids.length, hp = CFG.HP[Math.max(2, Math.min(8, n))];
  const od = ids.slice(); for(let i = n - 1; i > 0; i--){ const j = Math.floor(rnd() * (i + 1)); [od[i], od[j]] = [od[j], od[i]]; }
  const G = { rnd, od, P: new Map(), ti: -1, rd: 0, hap: '', lastHap: '', uid: 1, stamp: 0, cur: -1, hot: CFG.HOTS.includes(hot) ? hot : CFG.HOT_R };
  od.forEach(id => G.P.set(id, { id, hp, max: hp, hand: [], poi: 0, crs: 0, s: noSt(), out: 0, gd: -1 }));
  od.forEach(id => give(G, id, CFG.HAND));
  return G;
}
const P = (G, id) => G.P.get(id);
const alive = G => G.od.filter(id => !P(G, id).out);
// 引くカードを決める: ツボは POT_P、レアは RARE_P、わざは TRK_P、残りはふつうのカード(それぞれの中では、どれも同じ確率)
function drawB(G){
  let x = G.rnd(); const pick = (p, lo, n) => lo + Math.min(n - 1, Math.floor(x / p * n));
  if(x < CFG.POT_P) return POT; x -= CFG.POT_P;
  if(x < CFG.RARE_P) return pick(CFG.RARE_P, NI, RARE.length); x -= CFG.RARE_P;
  if(x < CFG.TRK_P) return pick(CFG.TRK_P, NT, POT - NT); x -= CFG.TRK_P;
  return pick(1 - CFG.POT_P - CFG.RARE_P - CFG.TRK_P, 0, NT);
}
function give(G, id, n){
  const p = P(G, id); let c = 0;
  for(let i = 0; i < n && p.hand.length < CFG.MAX; i++){ const it = mk(G.uid++, drawB(G)); if(gk(p) === 'tsu') plus(it, 1); p.hand.push(it); c++; }
  return c;
}
const hurt = (p, d) => { const x = Math.max(0, Math.round(d)); p.hp = Math.max(0, p.hp - x); return x; };
const healP = (p, d) => { if(p.s.brn) return 0; const b = p.hp; p.hp = Math.min(p.max, p.hp + Math.max(0, Math.round(d))); return p.hp - b; };
// HPが0の人を脱落にする(同時に倒れた人は、同じ順位)
function bury(G){
  const d = alive(G).filter(id => P(G, id).hp <= 0); if(!d.length) return d;
  G.stamp++; d.forEach(id => { const p = P(G, id); p.out = G.stamp; p.hand = []; p.poi = p.crs = 0; p.s = noSt(); });
  return d;
}
const over = G => alive(G).length <= 1;
// 状態異常にする。自分の番のあいだになったときは、次の番が終わるまで続くように1つ多くする
const sick = (G, p, k) => { p.s[k] = Math.max(p.s[k], p.id === G.cur ? 2 : 1); };
const cure = p => { p.poi = p.crs = 0; p.s = noSt(); };
// 番の終わり: 「次の自分の番が終わるまで」の状態異常を1つ進める
function turnEnd(G){ const p = P(G, G.cur); if(p) SK.forEach(k => { if(p.s[k] > 0) p.s[k]--; }); }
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
// 番のはじめ: 毒 → はらぺこ → ネコババの加護
function turnStart(G){
  const p = P(G, G.cur), ev = [];
  if(p.poi > 0){ const d = hurt(p, p.poi); p.poi--; ev.push({ k: 'poi', id: p.id, d }); const dead = bury(G); if(dead.length){ ev.push({ k: 'dead', ids: dead }); return ev; } }
  if(p.s.hun && p.hand.length){ const it = p.hand.reduce((m, x) => x.h > m.h ? x : m); if(it.h > 0){ take(p, it.u); ev.push({ k: 'hun', id: p.id, it }); used(G, p.id, it, ev); } }
  const c = gk(p) === 'nek' ? give(G, p.id, 1) : 0;
  ev.push({ k: 'turn', id: p.id, n: c });
  return ev;
}
function take(p, u){ const i = p.hand.findIndex(x => x.u === u); return i < 0 ? null : p.hand.splice(i, 1)[0]; }
const gmbK = (G, it) => { const l = lv(it, 'gmb'); if(!l) return 1; const lo = [0, .3, .6][l - 1], hi = [2.2, 2.4, 2.6][l - 1]; return lo + G.rnd() * (hi - lo); };
// 使ったあと: 1枚引く(もどってきたら引かない)。幸運があれば、もっと引く
function used(G, id, it, ev){
  const p = P(G, id); if(p.out) return;
  const r = lv(it, 'ret'); if(r && G.rnd() < .3 * r && p.hand.length < CFG.MAX){ p.hand.push(it); ev.push({ k: 'ret', id }); } else give(G, id, 1);
  const l = lv(it, 'lck'); if(l) give(G, id, l);
}
// すてる: 1枚すてて、1枚引く(すてたカードの性質は起きない)
function doSwap(G, u){ const p = P(G, G.cur), it = take(p, u); if(!it) return null; give(G, p.id, 1); return [{ k: 'swap', id: p.id, it }]; }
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
// 守りの数字にかける倍率: サビの雨・こごえ・相手の貫通
const gMul = (hap, p, atk) => (hap === 'rust' ? .5 : 1) * (p.s.frz ? .5 : 1) * (1 - .3 * lv(atk, 'prc'));
function guardSum(G, gs, atk, p){
  let s = 0; gs.forEach(([it, k]) => { s += it.g * k * elMul(atk.it.el, it.el); });
  return Math.round(s * gMul(G.hap, p, atk.it));
}
// 守りがそろったら、まとめて結果を出す。defs = Map(id → [カードの番号…])
function atkResolve(G, W, defs){
  const ev = [], from = P(G, W.from), next = [];
  W.wave.forEach(w => {
    const p = P(G, w.id); if(!p || p.out) return;
    const us = Array.from(new Set(defs.get(w.id) || [])).filter(u => p.hand.some(i => i.u === u && i.g > 0)).slice(0, guardMax(p));
    const its = us.map(u => take(p, u)).filter(Boolean);
    const g = guardSum(G, its.map(it => [it, gmbK(G, it)]), W, p) + (gk(p) === 'shi' ? 1 : 0), left = Math.max(0, w.pow - g), blk = Math.min(w.pow, g);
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
      const cs = p.crs, it = W.it; p.crs = 0;
      e.d = hurt(p, left + cs); if(cs) e.fx.push(['crs', cs]);
      if(it.el && G.rnd() < CFG.EL_P){ sick(G, p, EL_ST[it.el]); e.fx.push([EL_ST[it.el], 1]); }
      const pn = 2 * lv(it, 'poi') + (gk(from) === 'num' && w.id !== W.from ? 1 : 0); if(pn){ p.poi = Math.min(CFG.POI_MAX, p.poi + pn); e.fx.push(['poi', p.poi]); }
      if(lv(it, 'crs')) p.crs += 4 * lv(it, 'crs');
      ['diz', 'hun'].forEach(k => { if(lv(it, k)){ sick(G, p, k); e.fx.push([k, 1]); } });
      if(w.id !== W.from){
        if(lv(it, 'drn') && !from.out && from.hp > 0){ const h = healP(from, e.d * .3 * lv(it, 'drn')); if(h) e.fx.push(['drn', h]); }
        if(lv(it, 'stl')){ const n = grab(G, p, lv(it, 'stl'), from); if(n) e.fx.push(['stl', n]); }
      }
      if(lv(it, 'brk')){ const n = grab(G, p, lv(it, 'brk'), null); if(n) e.fx.push(['brk', n]); }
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
    ['diz', 'hun'].forEach(k => { if(lv(it, k)) sick(G, t, k); });
  }
  used(G, p.id, it, ev);
  return ev;
}
// 守護神のダメージ(守れない)
function zap(G, ev, f, id, d, e){
  const t = P(G, id), x = { k: 'dmg', id, f, d: hurt(t, d), fx: [] };
  if(EL_ST[e] && G.rnd() < CFG.EL_P){ sick(G, t, EL_ST[e]); x.fx.push([EL_ST[e], 1]); }
  ev.push(x); return x;
}
// 守護神の気まぐれ: 持ち主の番の終わりに GA_P の確率で、勝手に攻撃か妨害をする(相手はランダム。守れない)
function godAct(G){
  const p = P(G, G.cur); if(!p || p.out || p.gd < 0 || over(G) || G.rnd() >= CFG.GA_P) return null;
  const k = gk(p), oth = () => alive(G).filter(id => id !== p.id && P(G, id).hp > 0), pick = l => l[Math.floor(G.rnd() * l.length)];
  let w = G.rnd() < .5 ? 0 : 1; const ev = [], bad = (id, fx) => ev.push({ k: 'dmg', id, f: p.id, d: 0, fx: [fx] });
  // 物をねらう妨害は、物を持っている人から選ぶ。だれもいなければ攻撃にする
  const has = oth().filter(id => P(G, id).hand.some(it => k !== 'man' || it.h > 0));
  if(w && ['iwa', 'man', 'nek'].includes(k) && (!has.length || (k === 'nek' && p.hand.length >= CFG.MAX))) w = 0;
  if(w){
    const st = { hib: 'brn', shi: 'frz', gor: 'jlt', tsu: 'hun', num: 'diz' }[k];
    if(st){ const id = pick(oth()); sick(G, P(G, id), st); bad(id, [st, 1]); }
    else{
      const id = pick(has), t = P(G, id);
      if(k === 'man'){ take(t, t.hand.reduce((m, x) => x.h > m.h ? x : m).u); bad(id, ['nom', 1]); ev.push({ k: 'heal', id: p.id, h: healP(p, 3) }); }
      else if(grab(G, t, 1, k === 'nek' ? p : null)) bad(id, [k === 'nek' ? 'stl' : 'brk', 1]);
    }
  }else{
    const hit = (d, e) => { const l = oth(); return l.length ? zap(G, ev, p.id, pick(l), d, e) : null; };
    if(k === 'hib') hit(6, 1);
    else if(k === 'shi'){ const l = oth(), a = pick(l), b = pick(l.filter(x => x !== a)); [a, b].forEach(id => { if(id !== undefined) zap(G, ev, p.id, id, 3, 2); }); }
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

// =====================================================================
//  CPU の考え方(本人から見える情報だけで決める)
//  V = { me, hand, hap, pl: [{ id, hp, max, n, out, poi, crs, s, gd }] }  hp は見えないとき -1
// =====================================================================
const atkVal = it => (it.a + 6 * lv(it, 'bst')) * (lv(it, 'gmb') ? 1 + .1 * lv(it, 'gmb') : 1) * (1 + .12 * lv(it, 'prc')) + 2.5 * lv(it, 'poi') + 2 * lv(it, 'stl') + 1.5 * lv(it, 'brk') + 2 * lv(it, 'crs') + .1 * it.a * lv(it, 'drn');
// 手札に持っておく値打ち
const useVal = it => isTrick(it) ? 9 + 2 * (lv(it, 'rob') + 2 * lv(it, 'tax')) : Math.max(it.a, it.g * .9, it.h * .8) + it.tr.length;
function aiTurn(V, rnd, o){
  o = o || {};
  const me = V.pl.find(p => p.id === V.me), oth = V.pl.filter(p => !p.out && p.id !== V.me);
  const hand = V.hand, hpr = me.hp / me.max, m = oth.length, sum = it => (atkVal(it) + (it.el ? 1.5 + (me.gd >= 0 && gk(me) === 'hib' && it.el === 1 ? 4 : 0) : 0)) * (lv(it, 'aoe') ? (.6 + .1 * lv(it, 'aoe')) * Math.min(m, 3) : 1);
  if(!hand.length) return { a: 'none' };
  // 守護神がいなければ、ツボはすぐ使う
  const pot = me.gd < 0 && !o.noGod && hand.find(it => lv(it, 'pot')); if(pot) return { a: 'use', u: pot.u, to: -1 };
  // 回復
  const food = hand.filter(it => it.h >= 6 && (!me.s.brn || lv(it, 'cln')) && !['poi', 'crs', 'diz', 'hun'].some(k => lv(it, k))).sort((a, b) => b.h - a.h)[0];
  if(food && me.hp >= 0 && (hpr < .35 || (hpr < .6 && food.h >= 14)) && rnd() < .8) return { a: 'eat', u: food.u, to: V.me };
  // ねらう相手: 倒せそうな人 > 状態異常の人(1枚しか守れない) > 手札が少ない人 > 適当
  const best = hand.filter(it => it.a > 0).sort((a, b) => sum(b) - sum(a))[0];
  const t = oth.map(p => ({ id: p.id, s: rnd() * 14 + (best && p.hp >= 0 && p.hp <= best.a ? 12 : 0) + (isSick(p) ? 8 : 0) + (9 - p.n) + (p.hp >= 0 ? (1 - p.hp / p.max) * 5 : 0) })).sort((a, b) => b.s - a.s)[0];
  // わざ: カードをうばう・すてさせる・とりかえる
  if(!o.noTrick){
    const rich = oth.slice().sort((a, b) => b.n - a.n)[0], room = CFG.MAX - hand.length + 1;
    const tr = hand.map(it => {
      const l = k => lv(it, k); let s = 0;
      if(l('tax')) s = 5 * Math.min(room, oth.filter(p => p.n).length); else if(l('rob')) s = 6 * Math.min(l('rob'), room, rich.n); else if(l('dis')) s = 3.5 * Math.min(l('dis'), rich.n);
      else if(l('swp')) s = 4 * (rich.n - hand.length + 1) + Math.max(0, 7 - hand.reduce((q, x) => q + (x === it ? 0 : useVal(x)), 0) / Math.max(1, hand.length - 1)) * 3;
      return { it, s };
    }).sort((a, b) => b.s - a.s)[0];
    if(tr.s > 3 && tr.s + rnd() * 4 > (best ? sum(best) : 0)) return { a: 'use', u: tr.it.u, to: lv(tr.it, 'tax') ? -1 : rich.id };
  }
  if(!best || sum(best) < 4) return { a: 'swap', u: hand.slice().sort((a, b) => useVal(a) - useVal(b))[0].u };
  return { a: 'at', u: best.u, to: t ? t.id : -1 };
}
// 守り: 出す組み合わせを全部くらべて、いちばん得なものにする。使った分は引けるので、弱いカードほど気軽に出せる
function aiGuard(V, atk, pow, rnd){
  const me = V.pl.find(p => p.id === V.me), k = gMul(V.hap, me, atk), sh = gk(me) === 'shi' ? 1 : 0;
  const c = V.hand.filter(it => it.g > 0).map(it => ({ u: it.u, g: it.g * elMul(atk.el, it.el) * k, par: lv(it, 'par'), v: .35 + Math.max(0, useVal(it) - 5) * .3 - 1.5 * lv(it, 'thn') - 1.5 * lv(it, 'ref') + rnd() * .3 }));
  const val = d => { const x = d > 0 ? d + me.crs : 0; return x * (x >= me.hp ? 6 : 1); };
  let best = { s: -val(Math.max(0, pow - sh)), us: [] };
  const lim = guardMax(me), go = (i, g, par, cost, us) => {
    if(us.length){ const s = -val(Math.max(0, pow - Math.round(g) - sh)) * (par ? [.4, .2, 0][par - 1] : 1) - cost; if(s > best.s) best = { s, us }; }
    if(us.length >= lim) return; for(let j = i; j < c.length; j++) go(j + 1, g + c[j].g, Math.max(par, c[j].par), cost + c[j].v, us.concat(c[j].u));
  };
  go(0, 0, 0, 0, []); return best.us;
}
const viewOf = (G, id) => ({ me: id, hand: P(G, id).hand, hap: G.hap, pl: G.od.map(x => { const p = P(G, x); return { id: x, hp: G.hap === 'fog' && x !== id ? -1 : p.hp, max: p.max, n: p.hand.length, out: p.out, poi: p.poi, crs: p.crs, s: p.s, gd: p.gd }; }) });

const SIM = { newGame, P, alive, over, ranks, nextTurn, roundStart, turnStart, atkStart, atkResolve, doEat, doSwap, doTrick, isTrick, isSick, guardMax, aiTurn, aiGuard, viewOf, mk, nameOf, lv, BASE, NI, RARE, TR, TK, HAP, HK, CFG, give, guardSum, setGod, POT, NT, turnEnd, godAct, GOD, ST, SK, EL_ST, beats };
// =====================================================================
//  通信で送る形と、受け取ったときの確認
// =====================================================================
const pack = it => [it.u, it.b, it.a, it.g];      // 癒・属性・性質は、b から分かる
const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const isId = v => int(v, 0, 99);
function unpack(x){
  if(!Array.isArray(x) || x.length !== 4 || !int(x[0], 0, 1e6) || !int(x[1], 0, BASE.length - 1) || !int(x[2], 0, CFG.CAP) || !int(x[3], 0, CFG.CAP)) return null;
  return Object.assign(mk(x[0], x[1]), { a: x[2], g: x[3] });
}
const items = (l, max) => { const r = (Array.isArray(l) ? l : []).slice(0, max).map(unpack); return r.every(Boolean) ? r : null; };
const EK = ['hap', 'heat', 'dead', 'poi', 'turn', 'atk', 'hit', 'self', 'ret', 'eat', 'swap', 'use', 'skip', 'hun', 'dmg', 'heal', 'pot', 'gact'];
const FXK = TK.concat(SK, ['nom']);
const packEv = e => { const o = Object.assign({}, e); if(o.it) o.it = pack(o.it); if(o.its) o.its = o.its.map(pack); return o; };
function readEv(e){
  if(!e || !EK.includes(e.k)) return null;
  const o = { k: e.k }, num = k => { if(int(e[k], -1, 9999)) o[k] = e[k]; };
  ['id', 'to', 'd', 'n', 'h', 'g', 'pow', 'back', 'all', 'luck', 'dz', 'f', 'w'].forEach(num);
  if(e.k === 'gact' && !int(e.w, 0, 1)) return null;
  if(e.k === 'pot' || e.k === 'gact'){ if(!int(e.gd, 0, GOD.length - 1)) return null; o.gd = e.gd; }
  if(e.k === 'hap'){ if(!HK.includes(e.h)) return null; o.h = e.h; }
  if(e.k === 'dead'){ if(!Array.isArray(e.ids) || !e.ids.every(isId)) return null; o.ids = e.ids.slice(0, 8); }
  else if(e.k !== 'hap' && e.k !== 'heat' && !isId(o.id)) return null;
  if(['atk', 'eat', 'hun', 'swap', 'use'].includes(e.k)){ o.it = unpack(e.it); if(!o.it) return null; }
  if(e.k === 'hit'){ o.its = items(e.its, CFG.MAX); if(!o.its) return null; }
  if(e.k === 'hit' || e.k === 'dmg') o.fx = (Array.isArray(e.fx) ? e.fx : []).filter(f => Array.isArray(f) && FXK.includes(f[0]) && int(f[1], 0, 999)).slice(0, 14);
  return o;
}
// ホストから届いた「いまの様子」を確かめて、使いやすい形にする(おかしければ null)
const PHS = ['intro', 'hap', 'turn', 'def', 'show', 'end'];
function readView(m){
  if(!m || m.t !== 'v' || !int(m.s, 1, 1e9) || !int(m.st, 0, 1e9) || !PHS.includes(m.ph) || !int(m.rd, 0, 999)) return null;
  if(!Array.isArray(m.pl) || !m.pl.length || m.pl.length > 8) return null;
  const pl = m.pl.map(x => Array.isArray(x) && isId(x[0]) && int(x[1], -1, 999) && int(x[2], 1, 999) && int(x[3], 0, 99) && int(x[4], 0, 99) && int(x[5], 0, 999) && int(x[6], 0, 99)
    && Array.isArray(x[7]) && x[7].length === SK.length && x[7].every(q => int(q, 0, 9)) && int(x[8], -1, GOD.length - 1)
    ? { id: x[0], hp: x[1], max: x[2], n: x[3], poi: x[4], crs: x[5], out: x[6], s: Object.fromEntries(SK.map((k, i) => [k, x[7][i]])), gd: x[8] } : null);
  const hand = items(m.hand, CFG.MAX); if(!pl.every(Boolean) || !hand) return null;
  const v = { s: m.s, st: m.st, ph: m.ph, rd: m.rd, hap: HK.includes(m.hap) ? m.hap : '', cur: isId(m.cur) ? m.cur : -1, ht: CFG.HOTS.includes(m.ht) ? m.ht : 0, hand, pl, atk: null, dn: Array.isArray(m.dn) ? m.dn.filter(isId).slice(0, 8) : [], ev: [], rk: null };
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
function icon(it, cls){
  const w = el('span', 'fg-ic' + (it.el ? ' e' + it.el : '') + (isRare(it) ? ' rare' : '') + (cls ? ' ' + cls : '')); w.appendChild(el('span', 'm', BASE[it.b].ic));
  return w;
}
function stats(it){
  const s = el('span', 'fg-st'); if(isTrick(it)){ s.appendChild(el('i', 'w', 'わざカード')); return s; }
  [['a', '攻', it.a], ['g', '守', it.g], ['h', '癒', it.h]].filter(x => x[2]).forEach(([c, t, v]) => { const x = el('i', c); x.appendChild(el('small', '', t)); x.appendChild(document.createTextNode(String(v))); s.appendChild(x); });
  return s;
}
const elName = e => e ? EL_IC[e] + EL[e] : '';
function detail(it){
  const d = el('div', 'fg-det'); d.appendChild(icon(it, 'big'));
  const r = el('div', 'r'); r.appendChild(el('b', '', (isRare(it) ? '✨' : '') + nameOf(it)));
  const l = el('div', 'l'); l.appendChild(stats(it)); if(it.el) l.appendChild(el('em', 'fg-el e' + it.el, elName(it.el))); r.appendChild(l);
  it.tr.forEach(([k, lv0]) => r.appendChild(el('p', '', TR[k].ic + ' ' + TR[k].nm + ': ' + TR[k].d(lv0))));
  d.appendChild(r); return d;
}
const fxText = ([k, v]) => k === 'crs' ? '呪いで+' + v : k === 'poi' ? '毒' + v : k === 'drn' ? '吸血+' + v : k === 'nom' ? '食べ物を1枚食べられた' : k === 'stl' ? v + '枚うばわれた' : k === 'brk' ? v + '枚こわされた' : ST[k] ? ST[k].ic + ST[k].nm : '';
// 出来事を文にする
function evText(e, nm){
  const N = id => nm(id);
  switch(e.k){
    case 'hap': return HAP[e.h].ic + ' ' + HAP[e.h].nm + ' — ' + HAP[e.h].d;
    case 'heat': return '🔥 炉の熱で、全員に ' + e.d + ' ダメージ';
    case 'dead': return '💀 ' + e.ids.map(N).join('・') + ' が脱落';
    case 'poi': return '☠️ ' + N(e.id) + ' は毒で ' + e.d + ' ダメージ';
    case 'turn': return '▶ ' + N(e.id) + ' の番' + (e.n ? '(🐱加護で' + e.n + '枚引いた)' : '');
    case 'atk': return '⚔️ ' + N(e.id) + ' → ' + (e.all ? '全員' : N(e.to)) + ' : ' + nameOf(e.it) + '(威力 ' + e.pow + ')' + (e.luck ? ' 🐯加護で1.5倍!' : '') + (e.dz ? ' 😵めまいで相手はランダム!' : '');
    case 'hit': {
      const s = (e.its.length ? '🛡️ ' + e.its.map(nameOf).join('・') + ' で守り ' + e.g + ' → ' : '');
      const r = e.to !== undefined ? '残り ' + (e.pow - e.g) + ' を' + (e.to >= 0 ? ' ' + N(e.to) + ' に受け流した!' : 'かわした!') : e.d ? e.d + ' ダメージ' : '防ぎきった!';
      const f = e.fx.map(fxText);
      return N(e.id) + ' ' + s + r + (f.length ? '(' + f.join('・') + ')' : '') + (e.back ? ' / 攻撃した人に ' + e.back + ' 返した' : '');
    }
    case 'hun': return '🤤 ' + N(e.id) + ' ははらぺこで、' + nameOf(e.it) + ' を勝手に食べてしまった';
    case 'gact': return GOD[e.gd].ic + ' ' + GOD[e.gd].nm + '(' + N(e.id) + 'の守護神)が勝手に「' + GOD[e.gd].mv[e.w][0] + '」!';
    case 'pot': return '🏺 ' + N(e.id) + ' がツボを使った! ' + GOD[e.gd].ic + GOD[e.gd].nm + ' がついた';
    case 'dmg': return N(e.id) + (e.d ? ' に ' + e.d + ' ダメージ' + (e.fx.length ? '(' + e.fx.map(fxText).join('・') + ')' : '') : ' → ' + e.fx.map(fxText).join('・'));
    case 'heal': return '💚 ' + N(e.id) + ' のHP +' + e.h;
    case 'self': return '💥 ' + N(e.id) + ' も爆発で ' + e.d + ' ダメージ';
    case 'ret': return '🔁 ' + N(e.id) + ' の手札に、使ったカードがもどってきた';
    case 'eat': return '🍽️ ' + N(e.id) + (e.id === e.to ? ' は ' : ' が ' + N(e.to) + ' に ') + nameOf(e.it) + (e.id === e.to ? ' を食べた' : ' を食べさせた') + '(HP +' + e.h + ')';
    case 'swap': return '🗑️ ' + N(e.id) + ' は ' + nameOf(e.it) + ' をすてて、1枚引いた';
    case 'use': { const h = lv(e.it, 'rob') ? N(e.to) + ' から ' + e.n + '枚 うばった' : lv(e.it, 'dis') ? N(e.to) + ' に ' + e.n + '枚 すてさせた' : lv(e.it, 'swp') ? N(e.to) + ' と手札を全部とりかえた' : 'みんなから 合わせて' + e.n + '枚 うばった'; return BASE[e.it.b].ic + ' ' + N(e.id) + ' は ' + nameOf(e.it) + ' で、' + h + '!'; }
    case 'skip': return '💤 ' + N(e.id) + ' はカードがないので、番がとばされた';
  }
  return '';
}

// =====================================================================
//  ルール(ロビーと図鑑の両方で使う)
// =====================================================================
const RULE = [
  '2〜8人で遊べる。カードを' + CFG.HAND + '枚持って始まる。HPが0になったら脱落、最後まで残った人の勝ち',
  '順番に「自分の番」が来る。時間制限はない',
  '自分の番に使えるカードは1枚だけ。「攻撃する」「食べる・食べさせる」「わざを使う」「すてる」のどれか1つをすると、番が終わる',
  '攻撃されたら、カードを何枚でも出して守れる。「攻撃の数字 − 守りの数字の合計」がダメージ。状態異常が1つでもあると、守りに出せるのは1枚だけ',
  'カードは、使った分だけ引く(手札は' + CFG.MAX + '枚まで)。うばわれた分や、こわされた分は引けない',
  'カードには「攻・守・癒」の数字がある。攻で攻撃、守で守り、癒で回復できる',
  '「わざカード」は、カードをうばう・すてさせる・とりかえるなど、特別なことができる。わざは守れない',
  '属性は 🔥火 → ❄️氷 → ⚡雷 → 🔥火 の順に強い。守りの数字は、負けていると半分、勝っていると2倍になる',
  '火・氷・雷のダメージを受けると、やけど・こごえ・しびれになることがある',
  '「守護神のツボ」を使うと、守護神がランダムに1柱つく。守護神は番の終わりに、勝手に攻撃や妨害をしてくれる',
  '2周目から、周のはじめにハプニングが1つ起きる',
  '炉の熱: 試合が長引くと、周のはじめに全員がダメージを受ける。何周目からかは、ホストが選べる',
  'こまかいことは、試合中いつでも「図鑑」で見られる'
];

// =====================================================================
//  図鑑(試合中いつでも開ける。ロビーからも開ける)
// =====================================================================
let LIVE = null;                    // いまの試合: { v(), log, nm(id), mine(): '' | 'turn' | 'def' }
let bkTab = 'rule', bkFlt = 'all', bkT = 0;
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
  const T = [['rule', 'ルール'], ['item', 'カード'], ['tr', '性質'], ['st', '属性・状態異常'], ['god', '守護神'], ['hap', 'ハプニング']];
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
  s.textContent = k === 'turn' ? 'あなたの番!' : k ? '攻撃されてる!' : '';
}
// 新しい様子が届いたとき、「いま」と「きろく」だけ描き直す
function bookRefresh(){ if(bookOpen() && (bkTab === 'now' || bkTab === 'log')){ const b = document.getElementById('fg-bb'), y = b.scrollTop; drawBook(b); b.scrollTop = y; } }
function drawBook(b){
  b.textContent = '';
  const note = t => b.appendChild(el('p', 'cat-note', t)), sec = t => b.appendChild(el('div', 'eyebrow', t));
  const rows = l => { const s = el('div', 'cat-sec'); l.forEach(([a, ...t]) => { const r = el('div', 'cat-row'); r.appendChild(el('b', '', a)); t.forEach(x => r.appendChild(el('span', '', x))); s.appendChild(r); }); b.appendChild(s); };
  if(bkTab === 'now' && LIVE && LIVE.v()){
    const v = LIVE.v();
    sec(v.rd + '周目'); if(v.hap) rows([[HAP[v.hap].ic + ' ' + HAP[v.hap].nm, HAP[v.hap].d]]); else note('この周のハプニングはなし(2周目から起きる)');
    note('🔥 炉の熱: ' + (!v.ht ? 'なし' : v.rd >= v.ht ? 'いま毎周ダメージ中(次の周は ' + heatAt(v.ht, v.rd + 1) + ')' : v.ht + '周目から'));
    sec('みんなの様子(上から順番)');
    rows(v.pl.map(p => { const s = []; if(p.poi) s.push('☠️毒' + p.poi + '(番のはじめに' + p.poi + 'ダメージ)'); if(p.crs) s.push('🕯️呪い(次に受けるダメージ+' + p.crs + ')'); SK.forEach(k => { if(p.s[k]) s.push(ST[k].ic + ST[k].nm + ': ' + ST[k].d); }); if(p.gd >= 0 && !p.out) s.push(GOD[p.gd].ic + GOD[p.gd].nm + ' — 加護: ' + GOD[p.gd].p);
      return [(p.id === v.cur && !p.out ? '▶ ' : '') + LIVE.nm(p.id), p.out ? '脱落' : 'HP ' + (p.hp < 0 ? '?' : p.hp) + '/' + p.max + '・手札 ' + p.n + '枚'].concat(s); }));
    sec('自分の手札'); const s = el('div', 'cat-sec'); if(v.hand.length) v.hand.forEach(it => s.appendChild(detail(it))); else s.appendChild(el('p', 'cat-note', '何も持っていない')); b.appendChild(s);
  }else if(bkTab === 'log' && LIVE){
    note('新しい順'); const s = el('div', 'cat-sec fg-log'); LIVE.log.slice().reverse().forEach(t => s.appendChild(el('p', '', t))); b.appendChild(s);
  }else if(bkTab === 'item'){
    note('ふつうのカードが' + NT + '種類、わざカードが' + (NI - NT) + '種類、✨レアなカードが' + RARE.length + '種類。1枚引くとき、' + Math.round(CFG.RARE_P * 100) + '%でレア、' + Math.round(CFG.TRK_P * 100) + '%でわざカード、' + Math.round(CFG.POT_P * 100) + '%で守護神のツボが出る');
    const f = el('div', 'fg-flt');
    [['all', '全部'], ['a', '攻が高い'], ['g', '守が高い'], ['h', '癒が高い'], ['1', '🔥火'], ['2', '❄️氷'], ['3', '⚡雷'], ['w', 'わざ'], ['r', '✨レア']].forEach(([k, t]) => { const x = btn(bkFlt === k ? 'on' : '', t, () => { bkFlt = k; drawBook(b); }); f.appendChild(x); }); b.appendChild(f);
    let l = BASE.map((x, i) => mk(0, i));
    if(bkFlt === 'r') l = l.filter(isRare); else if(bkFlt === 'w') l = l.filter(isTrick); else if('agh'.includes(bkFlt)) l = l.filter(it => it[bkFlt] && it[bkFlt] === Math.max(it.a, it.g, it.h)).sort((x, y) => y[bkFlt] - x[bkFlt]); else if(bkFlt !== 'all') l = l.filter(it => it.el === +bkFlt);
    const s = el('div', 'cat-sec'); l.forEach(it => s.appendChild(detail(it))); b.appendChild(s);
  }else if(bkTab === 'st'){
    sec('属性の相性'); rows([['🔥火 → ❄️氷 → ⚡雷 → 🔥火', '矢印の先に強い', '守りの属性が攻撃に負けている: 守りが半分', '守りの属性が攻撃に勝っている: 守りが2倍', 'どちらかに属性がない・同じ属性: そのまま']]);
    sec('属性攻撃'); note('属性のある攻撃でダメージを与えると、' + CFG.EL_P * 100 + '%で状態異常にする'); rows([1, 2, 3].map(e => [elName(e) + ' → ' + ST[EL_ST[e]].ic + ST[EL_ST[e]].nm, ST[EL_ST[e]].d]));
    sec('状態異常'); note('1つでもあると、守りに出せるカードが1枚だけになる(毒と呪いもふくむ)。毒と呪いのほかは、次の自分の番が終わるまで続く。「清め」のあるカードを食べると全部治る');
    rows([['☠️ 毒', '番のはじめに毒の数だけダメージ。毒は1ずつへる(最大' + CFG.POI_MAX + ')'], ['🕯️ 呪い', '次に受ける攻撃のダメージが、呪いの数だけ増える']].concat(SK.map(k => [ST[k].ic + ' ' + ST[k].nm, ST[k].d])));
  }else if(bkTab === 'god'){
    note('「守護神のツボ」を自分の番に使うと、ランダムに1柱がつく。ほかの人と同じ守護神になることもある。もう1つ使うと、別の守護神に変わる。引くカードの約' + Math.round(CFG.POT_P * 100) + '%がツボ');
    note('持ち主の番の終わりに、' + Math.round(CFG.GA_P * 100) + '%で勝手に動いて、攻撃か妨害をする(半々)。相手はランダムで、選べない。守りでは防げない');
    rows(GOD.map(g => [g.ic + ' ' + g.nm, '加護: ' + g.p, '勝手に攻撃「' + g.mv[0][0] + '」: ' + g.mv[0][1], '勝手に妨害「' + g.mv[1][0] + '」: ' + g.mv[1][1]]));
  }else if(bkTab === 'tr'){
    note('性質のあるカードを使うと起きること。( )の中は、いつ効くか。レアなカードは、同じ性質でも数字が大きいことがある');
    rows(TK.map(k => [TR[k].ic + ' ' + TR[k].nm + '(' + TR[k].w + ')', TR[k].d(1)]));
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
  let v = null, lastEv = 0, sel = [], aim = '', sentKey = '', finT = 0;
  const log = [], ME = () => v && v.pl.find(p => p.id === E.myId);
  const live = { v: () => v, log, nm: id => E.nameOf(id), mine: () => ['turn', 'def'].includes(mode()) ? mode() : '' };
  const key = () => String(v.st);
  // いま自分ができること
  function mode(){
    if(!v) return 'wait'; const me = ME(); if(!me || me.out) return 'dead';
    if(v.ph === 'turn' && v.cur === E.myId) return sentKey === key() ? 'sent' : 'turn';
    if(v.ph === 'def' && v.atk && v.atk.w.some(w => w.id === E.myId)) return v.dn.includes(E.myId) || sentKey === key() ? 'sent' : 'def';
    return 'wait';
  }
  function onBegin(){
    stopped = false; v = null; lastEv = 0; sel = []; aim = ''; sentKey = ''; log.length = 0; LIVE = live;
    $('fg-top').textContent = 'FORGE'; $('fg-hap').textContent = ''; ['fg-pl', 'fg-stage', 'fg-panel', 'fg-hand'].forEach(id => { $(id).textContent = ''; });
    $('fg-stage').appendChild(el('b', '', '準備中…')); E.show('s-forge');
    PF.load(); PF.show(true, { amb: [0xff7847, 0xffb08f, 0xffd60a] });
  }
  function onMsg(m){
    if(stopped) return; const n = readView(m); if(!n || (v && n.s <= v.s)) return;
    const old = v; v = n;
    const newStep = !old || old.st !== v.st;
    sel = sel.filter(u => v.hand.some(i => i.u === u)); if(newStep){ aim = ''; if(v.ph === 'def' || (old && old.ph === 'def')) sel = []; }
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
    if(e.k === 'hap'){ PF.slam(HAP[e.h].nm, { color: 0xffd60a, size: 48 }); E.audio.beep(520, .2, .2); at(() => E.audio.beep(390, .3, .2), 180); }
    else if(e.k === 'atk'){ E.audio.beep(420, .1, .2); at(() => { const a = tile(e.id); v.pl.forEach(p => { if(a && !p.out && (e.all ? p.id !== e.id : p.id === e.to)){ const b = tile(p.id); if(b) PF.streak(a, b, [0xffffff, 0xff7847, 0x7fd8ff, 0xffe14d][e.it.el]); } }); }, 120); }
    else if(e.k === 'hit') at(() => { const t = tile(e.id); if(e.d){ if(t) PF.hitEl(t, 0xff453a, Math.min(1, e.d / 15)); E.audio.beep(150, .18, .26); if(e.id === E.myId) E.vibrate([0, 150, 50, 150]); } else { if(t) PF.pop(t, { color: 0x7fd8ff, power: .8 }); E.audio.beep(1320, .08, .16); } if(e.to >= 0){ const b = tile(e.to); if(t && b) PF.streak(t, b, 0xffffff); } }, 60);
    else if(e.k === 'eat'){ E.audio.beep(784, .1, .16); at(() => E.audio.beep(1046, .14, .16), 100); const t = tile(e.to); if(t) PF.pop(t, { color: 0x30e0a1, power: 1 }); }
    else if(e.k === 'dead') at(() => { e.ids.forEach(id => { const t = tile(id); if(t) PF.shatter(t, 0xff453a); }); E.audio.boom(.6); }, 300);
    else if(e.k === 'use'){ PF.slam(nameOf(e.it), { color: 0xc79bff, size: 40 }); E.audio.beep(620, .1, .18); at(() => E.audio.beep(415, .2, .2), 130); const a = tile(e.id); v.pl.forEach(p => { if(a && p.id !== e.id && !p.out && (e.to < 0 || p.id === e.to)){ const b = tile(p.id); if(b) PF.streak(b, a, 0xc79bff); if(p.id === E.myId) E.vibrate([0, 100, 50, 100]); } }); }
    else if(e.k === 'pot'){ PF.slam(GOD[e.gd].nm, { color: 0xffd60a, size: 46 }); E.audio.beep(392, .1, .18); at(() => E.audio.beep(587, .1, .18), 130); at(() => E.audio.beep(880, .28, .2), 260); const t = tile(e.id); if(t) PF.pop(t, { color: 0xffd60a, power: 1.2, star: true }); }
    else if(e.k === 'gact'){ PF.slam(GOD[e.gd].mv[e.w][0], { color: e.w ? 0xc79bff : 0xff9a3c, size: 38 }); E.audio.beep(e.w ? 330 : 494, .1, .2); at(() => E.audio.beep(e.w ? 262 : 740, .18, .2), 120); const t = tile(e.id); if(t) PF.pop(t, { color: 0xffd60a, power: 1 }); }
    else if(e.k === 'dmg') at(() => { const t = tile(e.id), o = e.f >= 0 && e.f !== e.id ? tile(e.f) : null; if(t && o) PF.streak(o, t, 0xffd60a); if(t) PF.hitEl(t, 0xffb02e, e.d ? Math.min(1, e.d / 12) : .3); if(e.d) E.audio.beep(170, .16, .22); if(e.id === E.myId) E.vibrate([0, 120]); }, 350);
    else if(e.k === 'heal'){ E.audio.beep(988, .16, .16); const t = tile(e.id); if(t) PF.pop(t, { color: 0x30e0a1, power: 1 }); }
    else if(e.k === 'poi' || e.k === 'heat' || e.k === 'self' || e.k === 'hun') E.audio.beep(200, .15, .18);
  }

  function render(){
    $('fg-top').textContent = v.rd ? v.rd + '周目' : 'FORGE'; $('fg-hap').textContent = v.hap ? HAP[v.hap].ic + ' ' + HAP[v.hap].nm : '';
    // みんな
    const pb = $('fg-pl'), md = mode(); pb.textContent = '';
    v.pl.forEach(p => {
      const me = p.id === E.myId, can = aim && !p.out && (aim === 'eat' || !me) && canTo(p);
      const t = btn('fg-p' + (me ? ' me' : '') + (p.out ? ' dead' : '') + (p.id === v.cur && !p.out ? ' cur' : '') + (v.ph === 'def' && v.atk && v.atk.w.some(w => w.id === p.id) ? ' tgt' : '') + (can ? ' can' : ''), '', () => { if(can && aim) act(aim, p.id); });
      t.dataset.id = p.id; t.appendChild(el('b', '', (p.gd >= 0 ? GOD[p.gd].ic : '') + E.nameOf(p.id)));
      const nv = el('span', 'v'); if(p.out) nv.textContent = '脱落'; else{ nv.appendChild(el('small', '', 'HP')); nv.appendChild(document.createTextNode(p.hp < 0 ? '?' : String(p.hp))); } t.appendChild(nv);
      const hp = el('span', 'hp'); hp.appendChild(el('i')); hp.firstElementChild.style.width = (p.hp < 0 ? 100 : Math.max(0, 100 * p.hp / p.max)) + '%'; if(p.hp >= 0 && p.hp / p.max < .35) hp.classList.add('low'); if(p.hp < 0) hp.classList.add('fog'); t.appendChild(hp);
      const nn = el('span', 'n'); if(!p.out){ nn.appendChild(document.createTextNode('🎒' + p.n)); } t.appendChild(nn);
      const bad = SK.filter(k => p.s[k]).length + (p.poi ? 1 : 0) + (p.crs ? 1 : 0);
      t.appendChild(el('span', bad > 3 ? 's x' : 's', p.out ? '' : (p.poi ? '☠️' + p.poi : '') + (p.crs ? '🕯️' + p.crs : '') + SK.map(k => p.s[k] ? ST[k].ic : '').join('') + (v.dn.includes(p.id) && v.ph === 'def' ? '✓' : '')));
      pb.appendChild(t);
    });
    $('s-forge').classList.toggle('aim', !!aim); $('s-forge').classList.toggle('many', v.pl.length > 6); $('s-forge').classList.toggle('pick', md === 'turn'); stage(); panel(md); hand(md);
  }
  function stage(){
    const s = $('fg-stage'); s.textContent = '';
    const scene = v.ev.filter(x => x.st === v.st).map(x => x.e), big = (t, sub) => { s.appendChild(el('b', '', t)); if(sub) s.appendChild(el('p', '', sub)); };
    if(v.ph === 'intro') big('最後の1人になるまで戦え!', '順番はランダム(上の左からの順)。炉の熱は' + (v.ht ? v.ht + '周目から' : 'なし'));
    else if(v.ph === 'def' && v.atk){
      const a = v.atk; s.appendChild(detail(a.it));
      big(E.nameOf(a.f) + ' → ' + a.w.map(w => E.nameOf(w.id)).join('・'), (a.hop ? '受け流された攻撃! ' : '') + '威力 ' + (a.w[0] ? a.w[0].pow : 0) + ' — 守りを待っているよ');
    }else if(v.ph === 'turn'){ big(v.cur === E.myId ? 'あなたの番!' : E.nameOf(v.cur) + ' の番…'); scene.filter(e => e.k !== 'turn').slice(-4).forEach(e => s.appendChild(el('p', '', evText(e, E.nameOf)))); }
    else if(v.ph === 'end') big('決着!');
    if(v.ph === 'def' && v.atk && !v.atk.hop) scene.filter(e => e.k === 'atk' && (e.luck || e.dz)).forEach(e => s.appendChild(el('p', 'me', e.dz ? '😵 めまいで相手はランダム!' : '🐯 加護で威力1.5倍!')));
    if(v.ph === 'hap' || v.ph === 'show' || v.ph === 'end') scene.slice(-9).forEach(e => { const p = el('p', e.k === 'dead' ? 'bad' : e.k === 'hap' || e.k === 'gact' ? 'hap' : '', evText(e, E.nameOf)); if((e.k === 'hit' || e.k === 'eat' || e.k === 'dmg') && (e.id === E.myId || e.to === E.myId)) p.classList.add('me'); s.appendChild(p); });
  }
  // カードを持っていない人からは、うばえない・すてさせられない
  const canTo = p => { const it = v.hand.find(i => i.u === sel[0]); return aim !== 'use' || !it || lv(it, 'swp') > 0 || p.n > 0; };
  function act(a, to){ if(mode() !== 'turn') return; const u = sel[0]; if(!Number.isInteger(u)) return; sentKey = key(); aim = ''; E.audio.init(); E.vibrate(20); E.send({ t: 'act', st: v.st, a, u, to: Number.isInteger(to) ? to : -1 }, true); render(); }
  function panel(md){
    const p = $('fg-panel'); p.textContent = ''; p.className = md;
    const its = sel.map(u => v.hand.find(i => i.u === u)).filter(Boolean), row = el('div', 'fg-btns');
    if(md === 'dead'){ p.appendChild(el('p', 'fg-hint', '脱落 — 観戦中(図鑑はいつでも見られるよ)')); return; }
    if(md === 'def'){
      const w = v.atk.w.find(x => x.id === E.myId), at = v.atk.it, me = ME(), one = guardMax(me) === 1, any = k => its.some(it => lv(it, k));
      const g = Math.round(its.reduce((q, it) => q + it.g * elMul(at.el, it.el), 0) * gMul(v.hap, me, at)) + (gk(me) === 'shi' ? 1 : 0);
      const d = Math.max(0, w.pow - g), dd = d ? d + me.crs : 0, why = d && me.crs ? '🕯️呪い+' + me.crs + ' ' : '';
      const h = el('div', 'fg-calc'); [['威力', w.pow, ''], ['−', '', 'o'], ['守り', g, 'g'], ['=', '', 'o'], ['ダメージ', dd, dd >= me.hp ? 'bad' : dd ? 'a' : 'g']].forEach(([t, n, c]) => { const x = el('span', c); x.appendChild(el('small', '', t)); if(n !== '') x.appendChild(el('b', '', String(n))); h.appendChild(x); }); p.appendChild(h);
      p.appendChild(el('p', 'fg-hint', why + (me.s.frz ? '🥶こごえで守り半分 ' : '') + (!its.length ? (one ? '状態異常なので、守りに出せるのは1枚だけ' : '守りに使うカードを選んでね(何枚でもOK)') : any('gmb') ? '🎲 運まかせなので、結果は変わるよ' : any('par') ? '💨 残ったダメージを受け流せるかも' : one ? '状態異常なので1枚だけ' : '') + (dd >= me.hp ? '(このままだと脱落!)' : '')));
      const go = us => { if(mode() !== 'def') return; sentKey = key(); E.audio.init(); E.vibrate(20); E.send({ t: 'def', st: v.st, us }, true); render(); };
      const a = btn('btn main', its.length > 1 ? its.length + '枚で守る' : 'これで守る', () => go(sel.slice())); a.disabled = !its.length; row.appendChild(btn('btn', 'そのまま受ける', () => go([]))); row.appendChild(a); p.appendChild(row); return;
    }
    if(md === 'sent'){ p.appendChild(el('p', 'fg-hint', v.ph === 'def' ? 'ほかの人を待ってるよ…' : '…')); return; }
    const mine = md === 'turn';
    const me = ME();
    if(aim && its.length === 1){
      p.appendChild(el('p', 'fg-hint', nameOf(its[0]) + (aim === 'eat' ? ' — だれに食べさせる?' : aim === 'use' ? ' — だれに使う?' : ' — だれを攻撃する?')));
      const g = el('div', 'fg-tg'); v.pl.filter(x => !x.out && (aim === 'eat' || x.id !== E.myId)).forEach(x => { const t = btn('', x.id === E.myId ? '自分' : E.nameOf(x.id), () => act(aim, x.id)); t.appendChild(el('small', '', aim === 'use' ? '🎒 ' + x.n + '枚' : 'HP ' + (x.hp < 0 ? '?' : x.hp))); if(!canTo(x)) t.disabled = true; g.appendChild(t); }); p.appendChild(g);
      row.appendChild(btn('btn', 'やめる', () => { aim = ''; render(); })); p.appendChild(row); return;
    }
    if(its.length === 1) p.appendChild(detail(its[0])); else p.appendChild(el('p', 'fg-hint', mine ? '使うカードを1枚選んでね' : 'カードを押すと、くわしく見られるよ'));
    const bad = SK.filter(k => me.s[k]); if(!its.length && bad.length) p.appendChild(el('p', 'fg-hint warn2', bad.map(k => ST[k].ic + ST[k].nm + ': ' + ST[k].d).join(' / ')));
    if(!mine) return;
    if(!its.length && me.gd >= 0 && !bad.length) p.appendChild(el('p', 'fg-hint', GOD[me.gd].ic + GOD[me.gd].nm + ' の加護: ' + GOD[me.gd].p));
    if(its.length !== 1) return;
    const row2 = el('div', 'fg-btns'), it = its[0], oth = v.pl.filter(x => !x.out && x.id !== E.myId);
    row.appendChild(btn('btn', '🗑️ すてて1枚引く', () => act('swap')));
    if(isTrick(it)){
      const solo = lv(it, 'pot') || lv(it, 'tax'), ok = lv(it, 'pot') || lv(it, 'swp') || oth.some(x => x.n > 0);
      const a = btn('btn god', '✨ わざを使う', () => { if(solo) act('use', -1); else if(oth.length === 1) act('use', oth[0].id); else{ aim = 'use'; render(); } }); a.disabled = !ok; row2.appendChild(a);
    }else{
      const a = btn('btn main', me.s.diz && !lv(it, 'aoe') ? '😵 攻撃(ランダム)' : '⚔️ 攻撃', () => { if(lv(it, 'aoe') || me.s.diz) act('at', -1); else if(oth.length === 1) act('at', oth[0].id); else{ aim = 'at'; render(); } }); a.disabled = it.a <= 0;
      const h = btn('btn', '🍽️ 食べる', () => { aim = 'eat'; render(); }); h.disabled = it.h <= 0;
      row.appendChild(h); row2.appendChild(a);
    }
    p.appendChild(row); p.appendChild(row2);
  }
  // 手札は 攻 → 守 → 癒 → わざ の順にならべる(見た目だけ)
  const main = it => isTrick(it) ? 'w' : it.a >= it.g && it.a >= it.h ? 'a' : it.g >= it.h ? 'g' : 'h', ORD = { a: 0, g: 1, h: 2, w: 3 }, LB = { a: '攻', g: '守', h: '癒', w: 'わざ' };
  function hand(md){
    const b = $('fg-hand'); b.textContent = ''; if(md === 'dead') return;
    v.hand.slice().sort((x, y) => (md === 'def' ? (y.g > 0) - (x.g > 0) : 0) || ORD[main(x)] - ORD[main(y)] || (x[main(x)] || 0) - (y[main(y)] || 0) || x.u - y.u).forEach(it => {
      const k = sel.indexOf(it.u), c = btn('fg-c' + (k >= 0 ? ' on' : '') + (it.el ? ' e' + it.el : ''), '', () => {
        const m2 = mode(); if(m2 === 'sent') return; const i = sel.indexOf(it.u); aim = '';
        if(m2 === 'def'){ if(!it.g) return; if(guardMax(ME()) === 1) sel = i >= 0 ? [] : [it.u]; else if(i >= 0) sel.splice(i, 1); else sel.push(it.u); }
        else sel = i >= 0 ? [] : [it.u];
        E.vibrate(10); render();
      });
      c.dataset.u = it.u;
      c.appendChild(icon(it)); c.setAttribute('aria-label', nameOf(it));
      // 大きい数字: 守るときは「この攻撃に対する守り」、それ以外はいちばん高い数字
      const def = md === 'def', m = def ? 'g' : main(it), n = def ? Math.round(it.g * elMul(v.atk.it.el, it.el) * gMul(v.hap, ME(), v.atk.it)) : it[m];
      const nb = el('span', 'num ' + m); nb.appendChild(el('small', '', LB[m])); if(m !== 'w') nb.appendChild(document.createTextNode(String(n))); c.appendChild(nb); if(def && !it.g) c.classList.add('no');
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
  const H = { G: null, ph: 'idle', st: 0, s: 0, W: null, defs: new Map(), ev: [], en: 0, T: 0, rk: null };
  // 自分の番と守りは、その人が決めるまでずっと待つ(next がなければ、時間では進まない)。通信が切れた人は、部屋のほうが抜けたことにする
  function phase(ph, ms, next){ H.ph = ph; H.st++; clearTimeout(H.T); if(next) H.T = setTimeout(() => { if(!stopped) next(); }, ms); }
  const note = l => l.forEach(e => H.ev.push([++H.en, H.st, packEv(e)]));
  function push(){
    const G = H.G; H.s++;
    if(H.ev.length > 60) H.ev.splice(0, H.ev.length - 60);
    // いまの場面の出来事は必ず、前の場面の出来事は大きくなりすぎない分だけ送る
    const now = H.ev.filter(x => x[1] === H.st); let size = JSON.stringify(now).length; const ev = now.slice();
    for(let i = H.ev.length - now.length - 1; i >= 0; i--){ size += JSON.stringify(H.ev[i]).length; if(size > 2200) break; ev.unshift(H.ev[i]); }
    E.players().forEach(({ id }) => {
      const me = G.P.get(id);
      const m = { t: 'v', s: H.s, st: H.st, ph: H.ph, rd: G.rd, hap: G.hap, ht: G.hot, cur: G.cur < 0 ? undefined : G.cur, hand: me ? me.hand.map(pack) : [], ev,
        pl: G.od.map(x => { const p = G.P.get(x); return [x, G.hap === 'fog' && x !== id && !p.out && H.ph !== 'end' ? -1 : p.hp, p.max, p.hand.length, p.poi, p.crs, p.out, SK.map(k => p.s[k]), p.gd]; }) };
      if(H.W && H.ph === 'def'){ m.atk = { f: H.W.from, it: pack(H.W.it), w: H.W.wave.map(w => [w.id, w.pow]), hop: H.W.hop }; m.dn = Array.from(H.defs.keys()); }
      if(H.rk) m.rk = H.rk;
      E.hostSend(id, m, true);
    });
  }
  // ロビーで選んだ「炉の熱」
  const readHot = () => { const b = document.querySelector('#l-forge button[data-r].on'), x = b ? parseInt(b.dataset.r, 10) : CFG.HOT_R; return CFG.HOTS.includes(x) ? x : CFG.HOT_R; };
  function hostStart(){
    stopHost(); Object.assign(H, { st: 0, s: 0, W: null, ev: [], en: 0, rk: null, ga: 0 }); H.defs = new Map();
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
    if(!P(G, G.cur).hand.length){ phase('show', CFG.SHOW_MS - 1000, advance); note(ev.concat({ k: 'skip', id: G.cur })); push(); return; }
    phase('turn', 0, null); note(ev); push();
  }
  function endAct(ev){ phase('show', CFG.SHOW_MS - 1000, advance); note(ev); push(); }
  function wave(first){
    const G = H.G, W = H.W; H.defs = new Map();
    W.wave.forEach(w => { if(!P(G, w.id).hand.some(i => i.g > 0)) H.defs.set(w.id, []); });     // 守れる物がない人は、待たない
    const all = W.wave.every(w => H.defs.has(w.id)); phase('def', 2200, all ? resolve : null);
    if(first) note([{ k: 'atk', id: W.from, to: W.wave[0].id, all: W.wave.length > 1 ? 1 : 0, it: W.it, pow: W.pow, luck: W.luck, dz: W.dz }]); push();
  }
  function resolve(){
    if(H.ph !== 'def') return; const n = H.W.wave.length, ev = atkResolve(H.G, H.W, H.defs);
    phase('show', CFG.SHOW_MS + 500 * Math.min(4, n - 1), () => { if(H.W && H.W.wave.length && !over(H.G)) wave(false); else advance(); }); note(ev); push();
  }
  function hostOnMsg(id, m){
    const G = H.G; if(!G || !m || m.st !== H.st || !G.P.has(id) || P(G, id).out) return;
    if(H.ph === 'turn' && id === G.cur){
      if(m.t === 'act'){
        if(m.a === 'swap' && int(m.u, 1, 1e6)){ const ev = doSwap(G, m.u); if(ev) endAct(ev); }
        else if(m.a === 'use' && int(m.u, 1, 1e6) && int(m.to, -1, 99)){ const ev = doTrick(G, m.u, m.to); if(ev) endAct(ev); }
        else if(m.a === 'eat' && int(m.u, 1, 1e6) && isId(m.to)){ const ev = doEat(G, m.u, m.to); if(ev) endAct(ev); }
        else if(m.a === 'at' && int(m.u, 1, 1e6) && int(m.to, -1, 99)){ const W = atkStart(G, m.u, m.to); if(W){ H.W = W; wave(true); } }
      }
    }else if(H.ph === 'def' && m.t === 'def' && H.W.wave.some(w => w.id === id) && !H.defs.has(id) && Array.isArray(m.us) && m.us.length <= CFG.MAX && m.us.every(u => int(u, 1, 1e6))){
      const own = P(G, id).hand; H.defs.set(id, Array.from(new Set(m.us)).filter(u => own.some(i => i.u === u && i.g > 0)).slice(0, guardMax(P(G, id))));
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
