import type { Locale } from "@/i18n/LanguageProvider";

type Answer = readonly [question: string, answer: string];
interface Ruling {
  id?: number;
  page?: number;
  "zh-CN": Answer;
  en?: Answer;
  ja?: Answer;
}

// 只记录核对过的判例要点，原文留在万代站点。编号属于日文单卡问答，页码属于对应英文 PDF。
const documents: Record<string, string> = {
  OP01: "https://en.onepiece-cardgame.com/pdf/qa_op01.pdf?20240405=",
  ST01: "https://en.onepiece-cardgame.com/pdf/qa_st-01-st-04.pdf?20240405=",
  OP09: "https://asia-en.onepiece-cardgame.com/pdf/qa_op09.pdf?20240830=",
  OP12: "https://en.onepiece-cardgame.com/pdf/qa_op12.pdf?20250801=",
  OP13: "https://en.onepiece-cardgame.com/pdf/qa_op13.pdf?20251024=",
  EB02: "https://en.onepiece-cardgame.com/pdf/qa_eb02.pdf?20250425=",
};

const rulings: Record<string, Ruling[]> = {
  "OP01-016": [
    {
      id: 116, page: 2,
      "zh-CN": ["可以拿非红色的草帽一伙卡吗？", "可以。只要有该特征且卡名不是奈美，颜色不限。"],
      en: ["Must the chosen card be red?", "No. Any color works for a Straw Hat Crew card other than Nami."],
      ja: ["赤以外も選べる？", "ナミ以外の《麦わらの一味》なら、色は問いません。"],
    },
    {
      id: 117, page: 2,
      "zh-CN": ["没有符合条件的卡怎么办？", "把看过的牌全部按自己选择的顺序放到卡组底。"],
      en: ["What if nothing qualifies?", "Return everything you inspected to the bottom, ordered as you like."],
      ja: ["対象が見つからない場合は？", "見た分をすべて、任意の順でデッキの下へ戻します。"],
    },
    {
      id: 118, page: 2,
      "zh-CN": ["卡组不足 5 张还能看吗？", "可以看完余下所有牌。查看期间不视为卡组已空。"],
      en: ["Fewer than five cards left?", "Inspect all remaining cards. The deck still counts as nonempty during inspection."],
      ja: ["残りが4枚以下なら？", "残り全部を確認できます。確認中に山札が空になった扱いにはなりません。"],
    },
    {
      id: 119, page: 3,
      "zh-CN": ["能拿另一卡号的奈美吗？", "不能。排除的是卡名，所以 ST01-007 也不能选。"],
      en: ["Is ST01-007 eligible?", "No. The exclusion covers every card named Nami, regardless of number."],
      ja: ["別番号のナミは対象になる？", "いいえ。カード名で除外するため、ST01-007も選べません。"],
    },
  ],
  "OP01-001": [
    { page: 1, "zh-CN": ["给领袖 2 张咚会翻倍吗？", "不会。满足条件后角色仍只加 1000 力量。"],
      en: ["Does a second DON!! double the bonus?", "No. The bonus remains +1000."],
      ja: ["ドン!!を2枚付ければ倍になる？", "いいえ。上昇値は＋1000のままです。"] },
    { page: 1, "zh-CN": ["先贴咚再登场的角色也加力量吗？", "是的，在己方回合也会获得这 1000 力量。"],
      en: ["Does a later arrival benefit?", "Yes. A Character played afterwards also gets the bonus on your turn."],
      ja: ["後から出したキャラも強化される？", "はい。自分のターン中はそのキャラにも適用されます。"] },
  ],
  "OP01-003": [
    { page: 1, "zh-CN": ["被这个效果重置的角色可以再攻吗？", "可以再次攻击。"],
      en: ["Can the reactivated Character make another attack?", "Yes."], ja: ["起こしたキャラで再攻撃できる？", "はい、可能です。"] },
  ],
  "OP01-004": [
    { page: 1, "zh-CN": ["对方发动事件卡的触发会让我抽牌吗？", "不会。使用触发与发动事件是两种不同的行为。"],
      en: ["Does an Event’s Trigger let me draw?", "No. Resolving a Trigger does not count as playing an Event."] },
    { page: 1, "zh-CN": ["抽牌在什么时候结算？", "先结算对方事件。若该角色因此离场，就不能抽牌。"],
      en: ["When is the draw resolved?", "Resolve the Event first. If it removed Usopp, there is no draw."] },
  ],
  "OP01-011": [
    { page: 2, "zh-CN": ["只剩这张手牌还能登场吗？", "可以登场，但没有其他手牌就无法发动登场效果。"],
      en: ["Can Gordon be my last card in hand?", "Yes. You can play him but cannot pay for the draw."] },
  ],
  "OP01-014": [
    { page: 2, "zh-CN": ["手里没有能登场的角色还能阻挡吗？", "可以，阻挡本身不要求手牌里有合适的角色。"],
      en: ["Can I block without a playable Character in hand?", "Yes. Blocking is still possible."] },
    { page: 2, "zh-CN": ["角色区已满时怎么登场？", "先公开要登场的牌，把场上 1 张己方角色放进废弃区，再让公开的角色登场。"],
      en: ["What if all five slots are occupied?", "Reveal the incoming card, trash a Character from your field, then play the revealed card."] },
  ],
  "ST01-001": [
    { page: 1, "zh-CN": ["能把另一张角色身上的咚转过来吗？", "不能。已经赋予的咚不算休息状态的咚。"],
      en: ["Can I move an attached DON!!?", "No. Attached DON!! does not qualify as rested DON!!."],
      ja: ["他のキャラに付けたドン!!を移せる？", "いいえ。付与済みのドン!!はレストのドン!!として扱いません。"] },
    { page: 1, "zh-CN": ["赋予后还要把咚横放吗？", "不必。已赋予角色的咚朝向不影响效果。"],
      en: ["Must that DON!! stay sideways?", "Its orientation no longer matters once attached."],
      ja: ["付けた後も横向きにする？", "付けた後の向きは自由です。"] },
  ],
  "ST01-002": [
    { page: 1, "zh-CN": ["阻挡后用反击把力量提到 6000 会改变目标吗？", "不会。阻挡已经成立，目标仍是阻挡的角色。"],
      en: ["Can a Counter raising the blocker to 6000 undo the block?", "No. The attack still targets the blocker."] },
  ],
  "ST01-004": [
    { page: 1, "zh-CN": ["登场回合已被横置还能靠速攻攻击吗？", "不能。休息状态下无法攻击。"],
      en: ["Can Rush bypass being rested?", "No. A rested attacker cannot attack."] },
  ],
  "ST01-005": [
    { page: 1, "zh-CN": ["可以指定另一张同名甚平吗？", "可以。排除的只有发动效果的这一张。"],
      en: ["Can Jinbe target a second copy?", "Yes. Only the specific attacker is excluded."] },
  ],
  "ST01-007": [
    { page: 1, "zh-CN": ["奈美能给自己贴咚吗？", "可以把休息的咚赋予自己。"],
      en: ["Can Nami attach the DON!! to herself?", "Yes."], ja: ["ナミ自身にも付けられる？", "はい、自身も対象になります。"] },
  ],
  "OP09-001": [
    { page: 1, "zh-CN": ["一定要在对方第一次攻击时用吗？", "可以留到之后的攻击，领袖或角色的攻击都可以，每回合最多一次。"],
      en: ["Must I use it on the first attack?", "No. Save it for a later Leader or Character attack that turn if you prefer."] },
  ],
  "OP09-081": [
    { page: 2, "zh-CN": ["同时写着登场时和攻击时的效果也被封锁吗？", "角色攻击时仍可通过攻击时的时机发动该效果。"],
      en: ["Can a shared On Play / When Attacking effect still work?", "Yes, when that Character attacks."] },
    { page: 2, "zh-CN": ["登场效果被无效就算原本没有效果吗？", "不算。无效不改变角色原有的效果。"],
      en: ["Does negation make a Character effectless by default?", "No. Its printed effect still counts as a base effect."] },
  ],
  "OP12-073": [
    { id: 992, page: 9, "zh-CN": ["己方场上的咚更多，还能加 1000 力量吗？", "不能。后半段的加力量也受咚数量条件限制。"],
      en: ["Do I get the power bonus when ahead on DON!!?", "No. The same condition governs the bonus."],
      ja: ["自分のドン!!が多くても強化できる？", "いいえ。後半のパワー上昇にも枚数条件がかかります。"] },
  ],
  "OP12-075": [
    { page: 9, "zh-CN": ["谁决定对方是否补咚？", "对方自行决定。"], en: ["Who chooses whether the opponent adds DON!!?", "Your opponent chooses."] },
  ],
  "OP12-078": [
    { page: 9, "zh-CN": ["咚多于对方还能让角色减 3000 吗？", "不能。减力量同样需要满足咚的数量条件。"],
      en: ["Can I apply −3000 while ahead on DON!!?", "No. The reduction is conditional too."] },
  ],
  "OP12-079": [
    { page: 9, "zh-CN": ["主要效果加入手牌的卡要公开吗？", "不用给对方看。"], en: ["Must I show the card added to my hand?", "No. It stays private."] },
  ],
  "OP13-042": [
    { page: 3, "zh-CN": ["可以把咚分给两个角色吗？", "不能。可以给领袖和一个角色各 2 张。"],
      en: ["Can two Characters share the DON!!?", "No. A two-and-two split between your Leader and one Character is allowed."] },
  ],
  "OP13-047": [
    { page: 3, "zh-CN": ["要被效果 KO 时能弃置自己吗？", "可以。这样离场不算 KO，不会发动被 KO 时的效果。"],
      en: ["Can Fossa trash himself to prevent his K.O.?", "Yes. This departure does not trigger On K.O. effects."] },
  ],
  "OP13-053": [
    { page: 3, "zh-CN": ["攻击时弃掉自己还能抽吗？", "能抽 1 张。攻击步骤结束后这次战斗也结束。"],
      en: ["Does trashing the attacker itself still give a draw?", "Yes. Draw one. The battle ends after the Attack Step."] },
  ],
  "OP13-054": [
    { page: 3, "zh-CN": ["生命有 4 张或更多时还能给领袖贴咚吗？", "不能。赋予休息咚的部分也要求生命不超过 3 张。"],
      en: ["Can I attach DON!! with four Life left?", "No. This part also requires three or fewer Life cards."] },
  ],
  "OP17-099": [
    { id: 1456, "zh-CN": ["支付发动成本后没手牌，还能加生命吗？", "对方选择加生命的选项时，手牌为空就跳过弃牌，仍可加生命。有手牌时必须弃 1 张。"],
      ja: ["コストを払って手札が尽きたらライフを増やせる？", "相手がその選択肢を選べば可能です。手札が残っている場合は1枚捨てます。"] },
  ],
  "EB02-022": [
    { page: 2, "zh-CN": ["统计力量至少 5000 的角色时包括自己吗？", "包括。按当前力量计算，符合条件的己方角色合计最多 2 张。"],
      en: ["Does Usopp count toward the limit of two?", "Yes, if his current power reaches 5000."] },
    { page: 3, "zh-CN": ["对面有 OP09-004 时，自己已经有两个符合条件的角色呢？", "此卡登场后力量变为 4000，此时仍只计 2 张。"],
      en: ["What if OP09-004 lowers this card to 4000?", "It no longer counts. Two other qualifying Characters still count as two."] },
  ],
};

export function cardReferenceNumber(raw: string) {
  const number = raw.trim().toUpperCase();
  return /^(?:[A-Z]+\d{2}|P)-\d{3}$/.test(number) ? number : null;
}

export function cardRulings(raw: string, locale: Locale) {
  const number = cardReferenceNumber(raw);
  if (!number) return null;
  const direct = `https://www.onepiece-cardgame.com/rules/qa.php?freewords=${number}&tab=cardqa&type=1`;
  const cardPage = `https://www.onepiece-cardgame.com/cardlist/?freewords=${number}&search=true`;
  const pdf = documents[number.split("-")[0]];
  const entries = (rulings[number] ?? []).map(row => {
    const language = row[locale] ? locale : row.en ? "en" : row.ja ? "ja" : "zh-CN";
    const [question, answer] = row[language]!;
    const english = row.page && pdf && (locale === "en" || !row.id);
    const href = english ? `${pdf}#page=${row.page}` : `${cardPage}#:~:text=Q${row.id}`;
    return { question, answer, language, href, id: row.id, source: english ? "en" : "ja" };
  });
  return { number, direct, cardPage, entries };
}
