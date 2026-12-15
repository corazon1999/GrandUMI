import type { CardTextLanguage } from "./cardReading";

// 站内译文仅对应仓库内的完整句段。按中文原文匹配，避免卡号不变但热更新改写效果后沿用旧译文。
type Translation = Partial<Record<Exclude<CardTextLanguage, "zh-CN">, string>>;
const translations = new Map<string, Translation>();
function register(source: string, text: Translation) {
  translations.set(source, text);
}

register("【登场时】查看己方卡组顶的5张牌，公开其中至多1张“奈美”以外的拥有《草帽一伙》特征的卡牌并收入手牌。之后，将剩余的卡牌自选顺序放回卡组的最下方。", {
  "zh-TW": "【登場時】查看牌庫頂的5張牌。可展示其中1張名稱不是「娜美」的《草帽一行人》牌並加入手牌。其餘的牌依任意順序放回牌庫底。",
  en: "[On Play] Check your top 5 cards. You may show and take into hand 1 Straw Hat Crew card unless it is named Nami. Put the rest under your deck in any order.",
  ja: "【登場時】山札の上5枚を確認し、ナミを除く《麦わらの一味》を1枚まで公開して手札へ。残りは自由な順で山札の下へ戻す。",
  fr: "[En jeu] Consultez les 5 premières cartes de votre deck. Vous pouvez révéler et prendre en main 1 carte de l’équipage du Chapeau de paille autre que Nami. Replacez le reste sous le deck dans l’ordre voulu.",
  ko: "【등장 시】덱 위 5장을 보고, 나미 이외의 《밀짚모자 일당》 카드 1장까지 공개해 패에 넣는다. 나머지는 원하는 순서로 덱 아래에 둔다.",
  th: "[เมื่อลงสนาม] ดูการ์ด 5 ใบบนสุดของเด็คเรา เปิดเผยการ์ดกลุ่มหมวกฟางที่ไม่ใช่นามิได้สูงสุด 1 ใบแล้วนำขึ้นมือ วางใบที่เหลือไว้ใต้เด็คตามลำดับที่ต้องการ",
});
register("【咚!!×1】【我方的回合中】己方的所有角色力量+1000。", {
  "zh-TW": "【咚!!×1】【己方回合】己方全體角色力量＋1000。",
  en: "[DON!! ×1] During your turn, each of your Characters gets +1000 power.",
  ja: "【ドン!!×1】自分のターン中、自分の全キャラのパワー＋1000。",
  fr: "[DON!! ×1] À votre tour, chacun de vos personnages gagne 1000 de puissance.",
  ko: "【동!!×1】자신의 턴 중 자신의 모든 캐릭터의 파워 +1000.",
  th: "[ดอน!! ×1] ในเทิร์นเรา คาแรกเตอร์ทุกใบของเรามีพลัง +1000",
});
register("【阻挡者】（对方宣告攻击后，可让此牌转为休息状态并成为攻击目标）", {
  "zh-TW": "【阻擋者】對手宣告攻擊後，可將此牌橫置，讓此牌成為攻擊目標。",
  en: "[Blocker] After the opponent declares an attack, you may rest this card to redirect the attack to it.",
  ja: "【ブロッカー】相手の攻撃宣言後、このカードをレストして攻撃先を自身に変更できる。",
  fr: "[Bloqueur] Après la déclaration d’une attaque adverse, vous pouvez incliner cette carte pour qu’elle en devienne la cible.",
  ko: "【블로커】상대가 공격을 선언한 뒤 이 카드를 레스트하여 공격 대상을 이 카드로 바꿀 수 있다.",
  th: "[บล็อกเกอร์] หลังฝ่ายตรงข้ามประกาศโจมตี สามารถเรสต์การ์ดนี้เพื่อเปลี่ยนเป้าหมายการโจมตีมาที่การ์ดนี้ได้",
});
register("【速攻】（登场当回合即可攻击）", {
  "zh-TW": "【速攻】登場的回合即可攻擊。", en: "[Rush] This Character may attack on the turn it enters play.",
  ja: "【速攻】登場したターンから攻撃できる。", fr: "[Ruée] Peut attaquer dès son arrivée en jeu.",
  ko: "【속공】등장한 턴부터 공격할 수 있다.", th: "[จู่โจม] โจมตีได้ในเทิร์นที่ลงสนาม",
});
const restedDon = {
  "zh-TW": "【啟動主要】【每回合1次】將至多1張橫置的咚!!附加給己方領袖或1張己方角色。",
  en: "[Activate: Main] Once a turn, attach up to 1 rested DON!! to your Leader or one of your Characters.",
  ja: "【起動メイン】【ターン1回】レスト中のドン!!を1枚まで、自分のリーダーか自分のキャラ1枚に付ける。",
  fr: "[Phase principale] Une fois par tour, attachez jusqu’à 1 DON!! incliné à votre leader ou à l’un de vos personnages.",
  ko: "【기동 메인】【턴 1회】레스트 상태인 동!! 1장까지 자신의 리더 또는 캐릭터 1장에 부여한다.",
  th: "[ใช้งานเมน] เทิร์นละครั้ง ติดดอน!! ที่เรสต์อยู่สูงสุด 1 ใบให้ลีดเดอร์หรือคาแรกเตอร์ 1 ใบของเรา",
};
register("【启动主要】【每回合1次】赋予此领袖或己方1张角色至多1张休息状态的咚!!。", restedDon);
register("【启动主要】【每回合1次】赋予己方1张领袖或角色至多1张休息状态的咚!!。", restedDon);
register("【主要】将对方至多1张力量不超过6000的角色KO。", {
  "zh-TW": "【主要】將對方至多1張力量6000以下的角色KO。", en: "[Main] K.O. up to 1 opposing Character with 6000 power or less.",
  ja: "【メイン】相手のパワー6000以下のキャラを1枚までKOする。", fr: "[Principal] Mettez K.O. jusqu’à 1 personnage adverse de puissance 6000 ou moins.",
  ko: "【메인】상대의 파워 6000 이하인 캐릭터 1장까지 KO시킨다.", th: "[เมน] KO คาแรกเตอร์ฝ่ายตรงข้ามที่มีพลังไม่เกิน 6000 ได้สูงสุด 1 ใบ",
});
register("发动此卡牌的【主要】效果。", {
  "zh-TW": "發動此牌的【主要】效果。", en: "Use this card’s Main effect.", ja: "このカードのメイン効果を使う。",
  fr: "Appliquez l’effet principal de cette carte.", ko: "이 카드의 메인 효과를 발동한다.", th: "ใช้เอฟเฟกต์เมนของการ์ดนี้",
});
register("此卡牌登场。", {
  "zh-TW": "讓此牌登場。", en: "Play this card.", ja: "このカードを場に出す。",
  fr: "Jouez cette carte.", ko: "이 카드를 등장시킨다.", th: "นำการ์ดนี้ลงสนาม",
});
register("抽取1张卡牌。", {
  "zh-TW": "抽1張牌。", en: "Draw 1.", ja: "1枚引く。", fr: "Piochez 1 carte.", ko: "1장 뽑는다.", th: "จั่ว 1 ใบ",
});
register("抽取2张卡牌，丢弃我方的1张手牌。", {
  "zh-TW": "抽2張牌，再丟棄1張手牌。", en: "Draw 2, then discard 1.", ja: "2枚引き、手札を1枚捨てる。",
  fr: "Piochez 2 cartes puis défaussez-en 1.", ko: "2장 뽑고 패를 1장 버린다.", th: "จั่ว 2 ใบ แล้วทิ้งการ์ดในมือ 1 ใบ",
});
register("可以丢弃我方的1张手牌：此卡牌登场。", {
  "zh-TW": "可丟棄1張手牌來讓此牌登場。", en: "You may discard 1 card to play this card.", ja: "手札1枚を捨てることでこのカードを出せる。",
  fr: "Vous pouvez défausser 1 carte pour jouer celle-ci.", ko: "패 1장을 버려 이 카드를 등장시킬 수 있다.", th: "สามารถทิ้งการ์ดในมือ 1 ใบเพื่อนำการ์ดนี้ลงสนาม",
});
register("从咚!!卡组中追加最多1张活跃状态的咚!!。", {
  "zh-TW": "從咚!!牌庫追加至多1張直立的咚!!。", en: "Add up to 1 active DON!! from your DON!! deck.", ja: "ドン!!デッキから1枚までアクティブで追加する。",
  fr: "Ajoutez jusqu’à 1 DON!! actif de votre deck DON!!.", ko: "동!! 덱에서 1장까지 액티브 상태로 추가한다.", th: "เพิ่มดอน!! จากเด็คดอน!! ในสภาพแอ็กทีฟสูงสุด 1 ใบ",
});
register("【阻挡者】", {
  "zh-TW": "【阻擋者】", en: "[Blocker]", ja: "【ブロッカー】", fr: "[Bloqueur]", ko: "【블로커】", th: "[บล็อกเกอร์]",
});
register("【反击】本次战斗中，己方领袖力量+3000。", {
  "zh-TW": "【反擊】本次戰鬥中，己方領袖力量＋3000。", en: "[Counter] Your Leader gets +3000 power this battle.", ja: "【カウンター】このバトル中、自分のリーダーのパワー＋3000。",
  fr: "[Contre] Votre leader gagne 3000 de puissance pendant ce combat.", ko: "【카운터】이 배틀 중 자신의 리더의 파워 +3000.", th: "[เคาน์เตอร์] ลีดเดอร์ของเรามีพลัง +3000 ในการต่อสู้นี้",
});
register("【KO时】抽1张牌。", {
  "zh-TW": "【被KO時】抽1張牌。", en: "[On K.O.] Draw 1.", ja: "【KO時】1枚引く。", fr: "[K.O.] Piochez 1 carte.", ko: "【KO 시】1장 뽑는다.", th: "[เมื่อถูก KO] จั่ว 1 ใบ",
});
register("【登场时】抽1张牌。", {
  "zh-TW": "【登場時】抽1張牌。", en: "[On Play] Draw 1.", ja: "【登場時】1枚引く。", fr: "[En jeu] Piochez 1 carte.", ko: "【등장 시】1장 뽑는다.", th: "[เมื่อลงสนาม] จั่ว 1 ใบ",
});

// 只为完整的固定句型展开数值。必须保留“己方／对方”“至多”和费用、力量的区别。
for (const cost of [1, 2, 3, 4, 5, 6]) {
  register(`将对方最多1张费用不高于${cost}的角色转为休息状态。`, {
    "zh-TW": `將對方至多1張費用${cost}以下的角色橫置。`,
    en: `Rest up to 1 opposing Character costing ${cost} or less.`,
    ja: `相手のコスト${cost}以下のキャラを1枚までレストする。`,
    fr: `Inclinez jusqu’à 1 personnage adverse de coût ${cost} ou moins.`,
    ko: `상대의 코스트 ${cost} 이하인 캐릭터 1장까지 레스트한다.`,
    th: `เรสต์คาแรกเตอร์ฝ่ายตรงข้ามที่มีคอสต์ไม่เกิน ${cost} สูงสุด 1 ใบ`,
  });
  register(`将对方最多1张费用不高于${cost}的角色KO。`, {
    "zh-TW": `將對方至多1張費用${cost}以下的角色KO。`,
    en: `K.O. up to 1 opposing Character costing ${cost} or less.`,
    ja: `相手のコスト${cost}以下のキャラを1枚までKOする。`,
    fr: `Mettez K.O. jusqu’à 1 personnage adverse de coût ${cost} ou moins.`,
    ko: `상대의 코스트 ${cost} 이하인 캐릭터 1장까지 KO시킨다.`,
    th: `KO คาแรกเตอร์ฝ่ายตรงข้ามที่มีคอสต์ไม่เกิน ${cost} สูงสุด 1 ใบ`,
  });
  bilingual(`将最多1张费用不高于${cost}的角色放回其持有者的手牌。`,
    `Return up to 1 Character costing ${cost} or less to its owner’s hand.`,
    `コスト${cost}以下のキャラ1枚までを持ち主の手札に戻す。`);
  bilingual(`将对方最多1张力量不高于${cost}000的角色KO。`,
    `K.O. up to 1 opposing Character with ${cost}000 or less power.`,
    `相手のパワー${cost}000以下のキャラを1枚までKOする。`);
  bilingual(`【登场时】将对方至多1张费用不超过${cost}的角色转为休息状态。`,
    `[On Play] Rest up to 1 opposing Character costing ${cost} or less.`,
    `【登場時】相手のコスト${cost}以下のキャラを1枚までレストする。`);
  bilingual(`【登场时】将己方卡组顶的${cost}张卡牌送入废弃区。`,
    `[On Play] Trash the top ${cost} from your deck.`, `【登場時】自分の山札の上${cost}枚をトラッシュに置く。`);
}
for (const [draw, discard] of [[1, 1], [2, 1], [2, 2]]) {
  bilingual(`【登场时】抽${draw}张牌，弃掉己方${discard}张手牌。`,
    `[On Play] Draw ${draw}, then discard ${discard}.`, `【登場時】${draw}枚引き、手札を${discard}枚捨てる。`);
}
for (const power of [2000, 3000, 4000]) {
  bilingual(`【反击】可以弃掉己方1张手牌：本次战斗中，己方至多1张领袖或角色力量+${power}。`,
    `[Counter] You may discard 1 card to give up to 1 of your Leaders or Characters +${power} power this battle.`,
    `【カウンター】手札1枚を捨てることで、このバトル中、自分のリーダーかキャラ1枚までをパワー＋${power}。`);
}
bilingual("发动此卡牌的【登场时】效果。", "Use this card’s On Play effect.", "このカードの登場時効果を使う。");
bilingual("发动此卡牌的【反击】效果。", "Use this card’s Counter effect.", "このカードのカウンター効果を使う。");
bilingual("发动此卡牌的【KO时】效果。", "Use this card’s On K.O. effect.", "このカードのKO時効果を使う。");
bilingual("对方生命卡牌不多于3张的场合，此卡牌登场。", "If your opponent has 3 or fewer Life, play this card.", "相手のライフが3枚以下なら、このカードを場に出す。");
bilingual("己方所有同时拥有《动物》和《阿拉巴斯坦王国》特征的角色获得【速攻】且力量+1000。",
  "Each of your Characters with both Animal and Kingdom of Alabasta gains Rush and +1000 power.",
  "自分の《動物》と《アラバスタ王国》の両方を持つ全キャラは、速攻を得てパワー＋1000。");
bilingual("【每回合1次】己方拥有《阿拉巴斯坦王国》特征的角色被KO时，抽1张牌。",
  "Once per turn, draw 1 when one of your Kingdom of Alabasta Characters is K.O.’d.",
  "【ターン1回】自分の《アラバスタ王国》のキャラがKOされたとき、1枚引く。");

// 基本卡组和常见判例。多段正文必须每段都有译文才能一起切换。
function bilingual(source: string, en: string, ja: string) {
  register(source, { en, ja });
}
bilingual("【咚!!×2】【攻击时】这次战斗里，对方力量至少为5000的角色不能使用【阻挡者】。",
  "[DON!! ×2] When attacking, opposing Characters with 5000 or more power cannot block this battle.",
  "【ドン!!×2】【アタック時】このバトル中、相手のパワー5000以上のキャラはブロッカーを使えない。");
bilingual("【咚!!×2】此角色获得【速攻】效果。（登场当回合即可攻击）",
  "[DON!! ×2] This Character gains Rush and can attack on the turn it is played.",
  "【ドン!!×2】このキャラは速攻を得て、登場したターンから攻撃できる。");
bilingual("【咚!!×1】【攻击时】本回合中，己方至多1张此角色以外的领袖或角色力量+1000。",
  "[DON!! ×1] When attacking, give up to 1 of your other Characters or your Leader +1000 power this turn.",
  "【ドン!!×1】【アタック時】このターン中、このキャラ以外の自分のリーダーかキャラ1枚までをパワー＋1000。");
bilingual("【登场时】赋予己方1张领袖或角色至多2张休息状态的咚!!。",
  "[On Play] Attach up to 2 rested DON!! to your Leader or one of your Characters.",
  "【登場時】レスト中のドン!!を2枚まで、自分のリーダーかキャラ1枚に付ける。");
bilingual("【咚!!×2】【攻击时】本次战斗中，对方不能发动【阻挡者】效果。",
  "[DON!! ×2] When attacking, prevent your opponent from using Blocker this battle.",
  "【ドン!!×2】【アタック時】このバトル中、相手はブロッカーを使えない。");
bilingual("【咚!!×1】此角色力量增加1000。", "[DON!! ×1] This Character gets +1000 power.", "【ドン!!×1】このキャラのパワー＋1000。");
bilingual("【反击】本次战斗中，己方至多1张领袖或角色力量+3000。",
  "[Counter] Boost up to 1 of your Leaders or Characters by 3000 power this battle.",
  "【カウンター】このバトル中、自分のリーダーかキャラ1枚までをパワー＋3000。");
bilingual("本回合中，我方最多1张领袖或角色力量+1000。",
  "Give up to 1 of your Leaders or Characters +1000 power this turn.",
  "このターン中、自分のリーダーかキャラ1枚までをパワー＋1000。");
bilingual("【主要】选择己方至多1张拥有《草帽一伙》特征的领袖或角色。本回合中，该领袖或角色攻击时，对方不能发动【阻挡者】效果。",
  "[Main] Choose up to 1 Straw Hat Crew Leader or Character you control. The opponent cannot use Blocker against its attacks this turn.",
  "【メイン】自分の《麦わらの一味》のリーダーかキャラを1枚まで選ぶ。このターン、そのカードの攻撃に対して相手はブロッカーを使えない。");
bilingual("将对方最多1张费用不高于3且拥有【阻挡者】效果的角色KO。",
  "K.O. up to 1 opposing Character with Blocker and cost 3 or less.",
  "相手のコスト3以下でブロッカーを持つキャラを1枚までKOする。");
bilingual("【启动主要】可以将此舞台转为休息状态：本回合中，己方至多1张拥有《草帽一伙》特征的领袖或角色力量+1000。",
  "[Activate: Main] You may rest this Stage to give up to 1 of your Straw Hat Crew Leaders or Characters +1000 power this turn.",
  "【起動メイン】このステージをレストできる。そうした場合、このターン中、自分の《麦わらの一味》のリーダーかキャラ1枚までをパワー＋1000。");
bilingual("【启动主要】【每回合1次】④（可将费用区相应张数的咚!!转为休息状态）：将己方至多1张费用不超过5且拥有《超新星》或《草帽一伙》特征的角色转为活跃状态，且本回合中，该角色力量+1000。",
  "[Activate: Main] Once per turn, you may rest 4 DON!! in your cost area to ready up to 1 of your Supernovas or Straw Hat Crew Characters costing 5 or less. It gets +1000 power this turn.",
  "【起動メイン】【ターン1回】コストエリアのドン!!4枚をレストできる。そうした場合、自分のコスト5以下の《超新星》か《麦わらの一味》のキャラ1枚までをアクティブにし、このターン中パワー＋1000。");
bilingual("【咚!!×1】【我方的回合中】【每回合1次】当对方发动事件时，抽1张牌。",
  "[DON!! ×1] Once on your turn, draw 1 when your opponent uses an Event.",
  "【ドン!!×1】【自分のターン中】【ターン1回】相手がイベントを発動したら1枚引く。");
bilingual("【登场时】可以将己方的1张手牌放置到卡组底：抽1张牌。",
  "[On Play] You may put 1 card from your hand under your deck to draw 1.",
  "【登場時】手札1枚を山札の下に戻すことで1枚引ける。");
bilingual("【咚!!×1】【阻挡时】将己方手牌中至多1张费用不超过2的红色角色卡牌登场。",
  "[DON!! ×1] When blocking, play up to 1 red Character from your hand costing 2 or less.",
  "【ドン!!×1】【ブロック時】手札から赤でコスト2以下のキャラを1枚まで出す。");
bilingual("【每回合1次】当对方进行攻击时可以发动。本回合中，对方至多1张领袖或角色力量-1000。",
  "Once per turn, when your opponent attacks, you may give up to 1 of their Leaders or Characters −1000 power for the turn.",
  "【ターン1回】相手の攻撃時に発動できる。このターン中、相手のリーダーかキャラ1枚までをパワー−1000。");
bilingual("己方的【登场时】效果无效。", "Your On Play effects are negated.", "自分の登場時効果を無効にする。");
bilingual("【启动主要】可以弃掉己方1张手牌：直到下个对方的回合结束时为止，对方的【登场时】效果无效。",
  "[Activate: Main] You may discard 1 card to negate opposing On Play effects through the end of your opponent’s next turn.",
  "【起動メイン】手札1枚を捨てることで、次の相手ターン終了まで相手の登場時効果を無効にできる。");
bilingual("【登场时】己方场上咚!!的张数不超过对方场上咚!!的张数时，从咚!!卡组补充至多1张活跃状态的咚!!。之后，直到下个对方的结束阶段结束时为止，己方“堂吉诃德·罗西南德”和所有拥有《心脏海盗团》特征的角色力量+1000。",
  "[On Play] If you have no more DON!! on the field than your opponent, add up to 1 active DON!! from your DON!! deck. Then your Donquixote Rosinante and Heart Pirates Characters get +1000 power through the end of your opponent’s next End Phase.",
  "【登場時】自分の場のドン!!が相手以下なら、ドン!!デッキから1枚までアクティブで追加。その後、次の相手の終了フェイズ終了まで、自分のロシナンテと《ハートの海賊団》の全キャラをパワー＋1000。");
bilingual("【登场时】将对方至多1张费用不超过3的角色KO。之后，对方可以从咚!!卡组补充1张活跃状态的咚!!。",
  "[On Play] K.O. up to 1 opposing Character costing 3 or less. Your opponent may then add 1 active DON!! from their DON!! deck.",
  "【登場時】相手のコスト3以下のキャラ1枚までをKO。その後、相手はドン!!デッキから1枚をアクティブで追加できる。");
bilingual("咚!!-1：此卡牌登场。", "DON!! −1 to play this card.", "ドン!!−1でこのカードを場に出す。");
bilingual("【主要】己方场上咚!!的张数不超过对方场上咚!!的张数时，抽1张牌。之后，本回合中，对方至多1张角色力量-3000。",
  "[Main] If your DON!! count on the field is at most your opponent’s, draw 1. Then give up to 1 opposing Character −3000 power this turn.",
  "【メイン】自分の場のドン!!が相手以下なら1枚引く。その後、このターン中、相手のキャラ1枚までをパワー−3000。");
bilingual("【主要】己方领袖为“山智”时，查看己方卡组顶的3张牌，将其中至多1张卡牌加入手牌。之后，其余牌按自选顺序放回卡组底。",
  "[Main] If your Leader is Sanji, check your top 3 cards and take up to 1 into your hand. Return the rest to the bottom in any order.",
  "【メイン】自分のリーダーがサンジなら、山札の上3枚を見て1枚まで手札に加える。残りを任意の順で山札の下へ戻す。");
bilingual("【阻挡者】【登场时】抽2张牌，弃掉己方1张手牌。之后，赋予己方领袖和1张角色各至多2张休息状态的咚!!。",
  "[Blocker] [On Play] Draw 2 and discard 1. Then attach up to 2 rested DON!! each to your Leader and one of your Characters.",
  "【ブロッカー】【登場時】2枚引いて手札を1枚捨てる。その後、自分のリーダーとキャラ1枚にレスト中のドン!!をそれぞれ2枚まで付ける。");
bilingual("己方特征包含《白胡子海盗团》的角色因对方的效果将要被KO时，可以改为将此角色送入废弃区，使该角色不会被KO。",
  "If an opposing effect would K.O. your Character with a type including Whitebeard Pirates, you may trash this Character instead.",
  "相手の効果で特徴に《白ひげ海賊団》を含む自分のキャラがKOされる場合、代わりにこのキャラをトラッシュに置ける。");
bilingual("【攻击时】可以将己方1张特征包含《白胡子海盗团》的角色送入废弃区：抽1张牌，本回合中，此角色获得【流放】效果。",
  "[When Attacking] You may trash one of your Characters with a type including Whitebeard Pirates to draw 1 and give this Character Banish this turn.",
  "【アタック時】特徴に《白ひげ海賊団》を含む自分のキャラ1枚をトラッシュに置ける。そうした場合、1枚引き、このターン中このキャラはバニッシュを得る。");
bilingual("【登场时】己方生命卡牌不超过3张时，抽2张牌。之后，赋予己方领袖至多1张休息状态的咚!!。",
  "[On Play] If you have at most 3 Life, draw 2 and then attach up to 1 rested DON!! to your Leader.",
  "【登場時】自分のライフが3枚以下なら、2枚引いた後、レスト中のドン!!を1枚まで自分のリーダーに付ける。");
bilingual("【登场时】己方力量为5000或更高的角色不超过2张时，将己方手牌中至多1张力量不超过6000且原本没有效果的角色卡牌登场。",
  "[On Play] If you have at most 2 Characters with 5000 or more power, play up to 1 Character with no base effects and power 6000 or less from your hand.",
  "【登場時】自分のパワー5000以上のキャラが2枚以下なら、手札から元々効果がなくパワー6000以下のキャラを1枚まで場に出す。");
bilingual("【攻击时】可以弃掉己方1张手牌：对方从下列效果中选1项。\n• 弃掉己方1张手牌。之后，将己方卡组顶的至多1张卡牌加入生命区顶。\n• 弃掉对方的1张手牌。",
  "[When Attacking] You may discard 1 card. If you do, your opponent chooses one option.\n• You discard 1 card, then move up to 1 card from the top of your deck to the top of your Life.\n• Your opponent discards 1 card.",
  "【アタック時】手札を1枚捨ててもよい。そうした場合、相手が次のどちらかを選ぶ。\n・自分の手札を1枚捨て、山札の上から1枚までをライフの上に置く。\n・相手の手札を1枚捨てる。");

// 起手教学中展示的领航及五张示例牌，卡文有变动时仍按原文精确匹配。
register("【登场时】己方领袖为“杰拉基尔·米霍克”时，抽1张牌。", {
  "zh-TW": "【登場時】若己方領袖為「喬拉可爾·密佛格」，抽1張牌。",
  en: "[On Play] If your Leader is Dracule Mihawk, draw 1 card.",
  ja: "【登場時】自分のリーダーが「ジュラキュール・ミホーク」の場合、カードを1枚引く。",
  fr: "[En jeu] Si votre Leader est Dracule Mihawk, piochez 1 carte.",
  ko: "【등장 시】자신의 리더가 ‘쥬라큘 미호크’라면 카드 1장을 뽑는다.",
  th: "【เมื่อลงสนาม】หากลีดเดอร์ของคุณคือ ดราคูล มิฮอว์ค จั่วการ์ด 1 ใบ",
});
register("【我方的回合结束时】己方领袖为“杰拉基尔·米霍克”时，将己方至多1张咚!!转为活跃状态。", {
  "zh-TW": "【己方回合結束時】若己方領袖為「喬拉可爾·密佛格」，將己方至多1張咚!!轉為活動狀態。",
  en: "[End of Your Turn] If your Leader is Dracule Mihawk, set up to 1 of your DON!! cards as active.",
  ja: "【自分のターン終了時】自分のリーダーが「ジュラキュール・ミホーク」の場合、自分のドン!!を1枚までアクティブにする。",
  fr: "[Fin de votre tour] Si votre Leader est Dracule Mihawk, redressez jusqu’à 1 de vos cartes DON!!.",
  ko: "【자신의 턴 종료 시】자신의 리더가 ‘쥬라큘 미호크’라면 자신의 동!!을 1장까지 액티브로 한다.",
  th: "【เมื่อจบเทิร์นของคุณ】หากลีดเดอร์ของคุณคือ ดราคูล มิฮอว์ค เลือกดง!! ของคุณไม่เกิน 1 ใบให้เป็นแอคทีฟ",
});
register("对方领袖拥有属性（斩）时，此领袖力量增加1000。", {
  en: "If the opposing Leader has the Slash attribute, this Leader gains 1000 power.",
  ja: "相手のリーダーが属性(斬)を持つ場合、このリーダーのパワーを＋1000。",
});
register("【启动主要】【每回合1次】可以将己方的1张卡牌转为休息状态：场上存在费用为5或更高的角色时，将己方至多3张咚!!转为活跃状态。之后，本回合中，己方无法登场角色卡牌。", {
  en: "[Activate: Main] [Once Per Turn] You may rest 1 of your cards: If there is a Character with a cost of 5 or more on the field, set up to 3 of your DON!! cards as active. Then, you cannot play Character cards for the rest of this turn.",
  ja: "【起動メイン】【ターン1回】自分のカード1枚をレストにできる：場にコスト5以上のキャラがいる場合、自分のドン!!を3枚までアクティブにする。その後、このターン中、自分はキャラカードを登場させられない。",
});
register("【我方的回合中】当此角色转为休息状态时，将对方至多1张处于休息状态且费用不超过2的角色KO。",{
  en: "[Your Turn] When this Character becomes rested, K.O. up to 1 rested opposing Character costing 2 or less.",
  ja: "【自分のターン中】このキャラがレストになった時、相手のレストのコスト2以下のキャラ1枚までをKOする。",
});
register("【我方的回合中】当此角色转为休息状态时，将对方至多1张费用不超过4的角色转为休息状态。",{
  en: "[Your Turn] When this Character becomes rested, rest up to 1 opposing Character costing 4 or less.",
  ja: "【自分のターン中】このキャラがレストになった時、相手のコスト4以下のキャラ1枚までをレストにする。",
});
register("【登场时】直到下个对方的结束阶段结束时为止，对方至多2张费用不超过5的角色无法转为休息状态。",{
  en: "[On Play] Up to 2 opposing Characters costing 5 or less cannot be rested until the end of your opponent's next End Phase.",
  ja: "【登場時】相手のコスト5以下のキャラ2枚までは、次の相手のエンドフェイズ終了時までレストにできない。",
});
register("【KO时】可以将己方的1张卡牌转为休息状态：将己方手牌中至多1张费用不超过5的绿色角色卡牌登场。",{
  en: "[On K.O.] You may rest 1 of your cards: Play up to 1 green Character card costing 5 or less from your hand.",
  ja: "【KO時】自分のカード1枚をレストにできる：自分の手札からコスト5以下の緑のキャラカード1枚までを登場させる。",
});
register("【我方的回合中】当此角色转为休息状态时，直到下个对方的结束阶段结束时为止，对方至多1张费用不超过9的角色无法转为休息状态。",{
  en: "[Your Turn] When this Character becomes rested, up to 1 opposing Character costing 9 or less cannot be rested until the end of your opponent's next End Phase.",
  ja: "【自分のターン中】このキャラがレストになった時、相手のコスト9以下のキャラ1枚までは、次の相手のエンドフェイズ終了時までレストにできない。",
});
register("【对方的攻击时】【每回合1次】可以弃掉己方1张手牌：本次战斗中，己方至多1张领袖或角色力量+2000。",{
  en: "[On Your Opponent's Attack] [Once Per Turn] You may trash 1 card from your hand: Up to 1 of your Leaders or Characters gains 2000 power for this battle.",
  ja: "【相手のアタック時】【ターン1回】自分の手札1枚を捨てることができる：自分のリーダーかキャラ1枚までを、このバトル中、パワー＋2000。",
});

export function translateCardText(source: string | undefined, requested: CardTextLanguage) {
  if (requested !== "zh-CN" && source) {
    const whole = translations.get(source)?.[requested];
    if (whole) return { text: whole, language: requested, fallback: false };
    const lines = source.split("\n").map(line => translations.get(line)?.[requested]);
    if (lines.every(Boolean)) return { text: lines.join("\n"), language: requested, fallback: false };
  }
  return { text: source, language: "zh-CN" as const, fallback: Boolean(source) && requested !== "zh-CN" };
}
