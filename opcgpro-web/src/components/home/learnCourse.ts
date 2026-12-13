/** 只展示每个残局相关的卡位。每次操作通过后才应用变更，重开章节时可从步数重建。 */
const cards = {
  captain: ["ST01-001", "路飞", "领航", 5000],
  sniper: ["ST01-002", "撒谎布", "2 费", 2000],
  duck: ["ST01-003", "卡鲁", "1 费", 3000],
  doctor: ["ST01-006", "乔巴", "1 费", 1000],
  navigator: ["ST01-007", "奈美", "1 费", 1000],
  robin: ["ST01-008", "罗宾", "3 费", 5000],
  franky: ["ST01-010", "弗兰奇", "4 费", 6000],
  brook: ["ST01-011", "布鲁克", "2 费", 3000],
  rush: ["ST01-012", "路飞", "5 费", 6000],
  counter: ["ST01-014", "毛皮强化", "1 费", 0],
  jet: ["ST01-015", "橡皮橡皮JET枪", "4 费", 0],
  kid: ["ST02-001", "基德", "领航", 5000],
  bepo: ["ST02-012", "贝宝", "1 费", 3000],
  law: ["ST02-009", "罗", "5 费", 6000],
  guard: ["ST02-013", "基德", "7 费", 7000],
} as const;

type CardKey = keyof typeof cards;

function card(key: CardKey, note = "", rested = false, bonus = 0) {
  const [number, name, cost, power] = cards[key];
  return { key, number, name, cost, power: power + bonus, rested, note };
}
export type LessonCard = ReturnType<typeof card>;

const me = card("captain");
const foe = card("kid");
const duck = card("duck");
const doctor = card("doctor", "阻挡者");
const robin = card("robin");
const restedBepo = card("bepo", "休息", true);
const jet = card("jet", "主要");
const spent = card("captain", "休息", true);
const charged = card("captain", "咚 × 1", false, 1000);
const hand = [duck, doctor, robin, card("brook"), jet];
export const lessonRoom = "UMI614";

export interface LessonBoard {
  phase: string;
  enemy: LessonCard[];
  field: LessonCard[];
  hand: LessonCard[];
  lifeCard?: LessonCard;
  life: number;
  enemyLife: number;
  active: number;
  rest: number;
  selected?: CardKey;
  dice?: [number, number];
  room?: boolean;
}

const board: LessonBoard = {
  phase: "我方主要阶段", enemy: [foe], field: [me], hand: [],
  active: 0, rest: 0, life: 5, enemyLife: 5,
};

export const commands = {
  roll: "投骰", first: "选择先手", second: "选择后手",
  redraw: "全部换手", keep: "保留手牌", start: "进入主要阶段",
  play: "确认出牌", don: "选择 1 张活跃咚", attack: "攻击", end: "结束回合",
  block: "发动阻挡", passBlock: "不阻挡", pass: "结束反击", take: "确认伤害",
  trigger: "发动触发", collect: "加入手牌", effect: "启动主要", cancel: "放弃效果",
  counter: "支付 1 咚", friend: "好友模式", match: "公开匹配", join: "加入房间", create: "创建房间",
  submit: "确认加入", cost: "支付 4 咚", draw: "抽牌",
} as const;

type Command = keyof typeof commands;
type Move = Command | `card:${CardKey}`;
interface Step {
  goal: string;
  move: Move;
  hint: string;
  changes: Partial<LessonBoard>;
  buttons: Command[];
}

function step(goal: string, move: Move, hint: string, changes: Partial<LessonBoard>, ...buttons: Command[]): Step {
  return { goal, move, hint, changes, buttons };
}

interface Chapter {
  title: string;
  setup: Partial<LessonBoard>;
  steps: Step[];
  result: string;
}

export const chapters: Chapter[] = [
  {
    title: "投骰与先手",
    setup: { phase: "决定先后手", dice: [0, 0] },
    steps: [
      step("投骰，点数较大的一方决定先后手。", "roll", "点数揭晓前还不能选先手。", { dice: [3, 3] }, "roll", "first"),
      step("双方都是 3 点。再投一次。", "roll", "平局要重投，直到分出高低。", { dice: [6, 2] }, "roll", "second"),
      step("你掷出 6 点。选择先手，争取先行动。", "first", "赢得投骰后可以选先手或后手，本章练习先手。", { phase: "我方先手", hand }, "first", "second"),
    ],
    result: "先手先行动，首回合少抽一张牌，只有 1 张咚。后手首回合可抽牌，有 2 张咚。",
  },
  {
    title: "更换起手",
    setup: { phase: "起手调度", hand: [jet, card("rush"), card("franky"), robin, card("rush")] },
    steps: [
      step("先手只有 1 咚，这手牌费用都偏高。换掉整手。", "redraw", "开局只能把 5 张一起换掉一次，不能只换一张。", { hand, phase: "换手已完成" }, "keep", "redraw"),
      step("换到了两张 1 费角色，进入主要阶段。", "start", "换手已用完，新手牌自动保留。", { phase: "先手第一个回合", active: 1 }, "redraw", "start"),
    ],
    result: "起手 5 张，换手的机会只有一次。留意前几个回合能用的费用。",
  },
  {
    title: "首回合的咚",
    setup: { phase: "先手第一个回合", active: 1, hand },
    steps: [
      step("先手首回合已获 1 咚。练习空过，把回合交给对手。", "end", "先手首回合跳过抽牌。双方在各自第一个回合都不能攻击。", { phase: "对手首回合 · 获得 2 咚" }, "draw", "attack", "end"),
      step("代替对手结束首回合，看看自己增加了几张咚。", "end", "后手第一回合也不能攻击。结束回合后轮到你。", { phase: "我方第二个回合 · 已抽牌", active: 3, hand: [...hand, card("navigator")] }, "end", "attack"),
    ],
    result: "你现在有 3 咚。通常每回合增加 2 咚，咚卡组一共 10 张。",
  },
  {
    title: "打出角色",
    setup: { active: 1, hand: [robin, duck, card("rush")] },
    steps: [
      step("点击手牌中费用不超过 1 的角色。", "card:duck", "费用标在牌下。1 咚只能支付卡鲁的费用。", { selected: "duck" }),
      step("确认出牌，让卡鲁登场。", "play", "出牌会把用于支付的咚变为休息状态。", { field: [me, duck], hand: [robin, card("rush")], active: 0, rest: 1 }, "play", "attack"),
    ],
    result: "卡鲁已从手牌移入角色区。普通角色在登场回合不能攻击。",
  },
  {
    title: "赋予咚",
    setup: { active: 3, field: [me, duck] },
    steps: [
      step("选择 1 张活跃咚，准备提升领航的力量。", "don", "先选咚，再选领航或角色。", { phase: "赋予 1 咚 · 选择目标" }, "attack", "don"),
      step("把咚贴给我方领航路飞。", "card:captain", "点击我方标有「领航」的路飞。", { field: [charged, duck], active: 2, phase: "赋予完成" }),
    ],
    result: "路飞从 5000 升至 6000。每张贴咚在你的回合提供 1000 力量，贴出的咚不能再用来付费。",
  },
  {
    title: "攻击领航",
    setup: { phase: "我方第二个回合", active: 2, field: [charged, card("duck", "刚登场")] },
    steps: [
      step("选择可攻击的我方领航。", "card:captain", "卡鲁本回合刚登场。选择力量 6000 的路飞。", { selected: "captain" }),
      step("宣告攻击。", "attack", "点击「攻击」再选择对方目标。", { phase: "选择攻击目标" }, "end", "attack"),
      step("攻击对方领航。对手本次不阻挡、不反击。", "card:kid", "选择上方的基德。", { field: [card("captain", "咚 × 1", true, 1000), duck], enemyLife: 4, phase: "攻击命中" }),
    ],
    result: "攻击者横置，6000 对 5000 命中。对方失去 1 点生命，将生命牌加入手牌。",
  },
  {
    title: "攻击角色",
    setup: { enemy: [foe, restedBepo, card("law")], field: [me, duck] },
    steps: [
      step("用上回合登场的卡鲁清理对方角色。", "card:duck", "选我方力量 3000 的卡鲁，保留领航待命。", { selected: "duck", phase: "攻击 · 选择目标" }),
      step("选择对方已休息且力量不高于卡鲁的角色。", "card:bepo", "通常只能攻击休息状态的角色。贝宝已经横置。", { field: [me, card("duck", "休息", true)], enemy: [foe, card("law")], phase: "贝宝被击倒" }),
    ],
    result: "力量相同也能命中。角色被击倒后进入废弃区，对方领航不失去生命。",
  },
  {
    title: "速攻突袭",
    setup: { active: 5, hand: [card("rush", "速攻"), card("franky")] },
    steps: [
      step("选择带有「速攻」的角色登场。", "card:rush", "手牌中 5 费的路飞拥有速攻。", { field: [me, card("rush", "速攻")], hand: [card("franky")], active: 0, rest: 5 }),
      step("选择刚登场的角色发动攻击。", "card:rush", "速攻允许角色在登场回合攻击。点击场上 5 费路飞。", { selected: "rush", phase: "速攻 · 选择目标" }),
      step("直接攻击对方领航。对手放弃防守。", "card:kid", "选对方领航基德。", { field: [me, card("rush", "休息", true)], enemyLife: 4, phase: "速攻命中" }),
    ],
    result: "速攻角色可以立即进攻。记得仍要遵守双方首回合的攻击限制。",
  },
  {
    title: "阻挡攻击",
    setup: { phase: "阻挡阶段 · 对方攻击领航", field: [me, doctor, duck], enemy: [card("kid", "攻击中", true)] },
    steps: [
      step("点击拥有「阻挡者」的活跃角色保护领航。", "card:doctor", "只有活跃的阻挡者可以阻挡。选择乔巴。", { selected: "doctor" }, "passBlock"),
      step("发动阻挡，将攻击转向乔巴。", "block", "不阻挡会让领航继续承受攻击。", { field: [me, card("doctor", "阻挡中", true), duck], phase: "反击阶段 · 乔巴受击" }, "block", "passBlock"),
      step("不花手牌，结束反击。", "pass", "乔巴已接下攻击。结束反击即可结算。", { field: [me, duck], phase: "乔巴被击倒" }, "pass"),
    ],
    result: "乔巴挡下了这次攻击。阻挡者横置并代替原目标参与战斗，领航保住了生命。",
  },
  {
    title: "手牌反击",
    setup: { phase: "反击阶段 · 对方攻击领航", enemy: [card("kid", "攻击中", true, 1000)], hand: [card("duck", "反击 +1000"), card("brook", "反击 +2000")] },
    steps: [
      step("对手力量 6000。只用一张手牌，让领航力量超过对手。", "card:brook", "相同力量会被击中。布鲁克的反击值为 2000。", { field: [card("captain", "反击 +2000", false, 2000)], hand: [card("duck", "反击 +1000")] }, "pass"),
      step("力量已达 7000。结束反击，保留另一张手牌。", "pass", "现在已超过对手的 6000，不必继续弃牌。", { phase: "防守成功" }, "pass"),
    ],
    result: "反击值只在本次战斗中有效。用来反击的角色牌进入废弃区，无需支付登场费用。",
  },
  {
    title: "反击事件",
    setup: { phase: "反击阶段 · 对方攻击领航", enemy: [card("kid", "攻击中", true, 2000)], active: 1, hand: [card("counter", "反击 +3000"), jet] },
    steps: [
      step("对方力量 7000。打出反击事件「毛皮强化」。", "card:counter", "「主要」事件不能在反击阶段打出。", { selected: "counter" }, "pass"),
      step("支付事件的费用。", "counter", "反击事件也要支付费用，这张需要 1 张活跃咚。", { active: 0, rest: 1, hand: [jet], phase: "反击事件 · 选择目标" }, "counter", "pass"),
      step("选择正在被攻击的己方领航。", "card:captain", "让路飞在本次战斗中增加 3000 力量。", { field: [card("captain", "反击 +3000", false, 3000)], phase: "防守成功" }),
    ],
    result: "本次战斗中，领航以 8000 挡住了 7000 的攻击。回合结束前可以留咚准备反击事件。",
  },
  {
    title: "生命触发",
    setup: { phase: "反击阶段 · 对方攻击领航", enemy: [card("kid", "攻击中", true)], life: 2 },
    steps: [
      step("不再反击，让这次攻击命中。", "pass", "结束反击，双方力量相同，领航将受到伤害。", { phase: "领航受到 1 点伤害" }, "pass", "end"),
      step("确认伤害，查看生命区最上方的一张牌。", "take", "先确认伤害，才能看这张生命牌。", { life: 1, lifeCard: card("sniper", "触发 · 登场"), phase: "生命牌 · 选择是否触发" }, "take"),
      step("发动撒谎布的触发效果，让他直接登场。", "trigger", "本次选择触发，放弃将这张牌加入手牌。", { field: [me, card("sniper")], lifeCard: undefined, phase: "撒谎布登场" }, "collect", "trigger"),
    ],
    result: "有「触发」的生命牌可以选择使用触发效果。撒谎布因此直接登场，不消耗咚。",
  },
  {
    title: "启动领航效果",
    setup: { field: [me, duck], rest: 1 },
    steps: [
      step("费用区只剩休息咚。选择路飞领航。", "card:captain", "通常不能直接赋予休息咚。点击我方领航使用卡效。", { selected: "captain" }, "don"),
      step("发动路飞每回合一次的启动主要效果。", "effect", "选择「启动主要」，将休息咚变成攻击资源。", { phase: "启动主要 · 选择赋予对象" }, "attack", "effect"),
      step("把休息咚赋予卡鲁。", "card:duck", "路飞可以把 1 张休息咚赋予我方领航或角色，本次给卡鲁。", { field: [me, card("duck", "咚 × 1", false, 1000)], rest: 0, phase: "本回合已发动" }, "cancel"),
    ],
    result: "卡鲁提升至 4000。路飞可以利用已经用来付费的咚，每回合限一次。",
  },
  {
    title: "主要事件",
    setup: { active: 4, hand: [jet, card("counter", "反击")], enemy: [foe, card("guard"), card("law")] },
    steps: [
      step("打出能击倒对方角色的主要事件。", "card:jet", "选择 4 费的「橡皮橡皮JET枪」。毛皮强化用于反击。", { selected: "jet" }),
      step("支付 4 咚，发动事件。", "cost", "这张事件要将 4 张活跃咚转为休息状态。", { active: 0, rest: 4, hand: [card("counter", "反击")], phase: "击倒力量不高于 6000 的对方角色" }, "cost", "end"),
      step("选中满足力量限制的对方角色。", "card:law", "不能选领航。角色基德的力量是 7000，罗是 6000。", { enemy: [foe, card("guard")], phase: "罗被击倒" }, "cancel"),
    ],
    result: "卡效可以选中活跃角色。先看目标类型，再看力量和费用限制。",
  },
  {
    title: "最后一击",
    setup: { enemyLife: 1, field: [me, robin], active: 1, phase: "决胜回合 · 对手仅有一次 +1000 反击" },
    steps: [
      step("先用领航消耗对手最后一张生命牌。", "card:captain", "先选路飞。留 1 咚给下一位攻击者。", { selected: "captain", phase: "攻击 · 选择目标" }, "don"),
      step("攻击对手领航，对手这次不反击。", "card:kid", "点击基德，先把对方生命降到 0。", { field: [spent, robin], enemyLife: 0, phase: "对方生命为 0 · 还差一击" }),
      step("对手还有 +1000 反击。选 1 张活跃咚。", "don", "对手可以防到 6000。先选择咚。", { phase: "赋予 1 咚 · 选择目标" }, "end", "don"),
      step("把咚贴给仍可攻击的罗宾。", "card:robin", "路飞已休息，给上回合已登场的罗宾加力量。", { field: [spent, card("robin", "咚 × 1", false, 1000)], active: 0, phase: "我方主要阶段" }),
      step("选择力量 6000 的罗宾进攻。", "card:robin", "同一张休息牌不能再次参加攻击。", { selected: "robin", phase: "攻击 · 选择目标" }, "end"),
      step("攻击对手领航，完成最后一击。", "card:kid", "生命为 0 时再命中领航即可获胜。", { field: [spent, card("robin", "攻击中", true, 1000)], enemy: [card("kid", "反击 +1000", false, 1000)], phase: "6000 对 6000 · 我方获胜" }),
    ],
    result: "0 生命时还可以防守。对手反击后仍与你力量相同，攻击命中，你赢得了对局。",
  },
  {
    title: "联机入房",
    setup: { phase: "本机演练 · 选择一套完整卡组", field: [], enemy: [], room: true, hand: [card("captain", "主卡组 50 张"), card("kid", "主卡组 46 张")] },
    steps: [
      step("选择含 1 张领航和 50 张主卡的练习卡组。", "card:captain", "基德这套还缺 4 张，选择路飞这套。", { phase: "本机演练 · 路飞卡组", hand: [card("captain", "主卡组 50 张")] }),
      step("朋友已建好房间。选择约战模式。", "friend", "公开匹配会随机寻找对手，与朋友约战请选好友模式。", { phase: "本机演练 · 好友模式" }, "match", "friend"),
      step("朋友已给你房间码，选择进入现有房间。", "join", "只有房主需要创建房间。", { phase: "本机演练 · 加入房间" }, "create", "join"),
      step(`输入教学房间码 ${lessonRoom}，确认加入。不会发出联网请求。`, "submit", "核对 6 位房间码，注意数字顺序。", { phase: "已完成入房演练" }, "submit"),
    ],
    result: "实战时，先选自己的卡组，在好友模式输入房主分享的房间码。想随机找对手时可以使用公开匹配。",
  },
];

export interface LearnProgress {
  current: number;
  positions: number[];
  completed: boolean[];
}

export function readProgress(raw: string | null): LearnProgress {
  let saved: Partial<LearnProgress> = {};
  try { saved = JSON.parse(raw || "{}") ?? {}; } catch { /* 损坏的本机记录按新进度处理。 */ }
  const index = saved.current ?? 0;
  const positions = chapters.map(({ steps }, i) => {
    const value = saved.positions?.[i] ?? 0;
    return Number.isInteger(value) && value >= 0 && value <= steps.length ? value : 0;
  });
  return {
    current: Number.isInteger(index) && chapters[index] ? index : 0,
    positions,
    completed: chapters.map(({ steps }, i) => saved.completed?.[i] === true || positions[i] === steps.length),
  };
}

export function lessonAt(progress: LearnProgress) {
  const chapter = chapters[progress.current];
  const position = progress.positions[progress.current];
  const scene = { ...board, ...chapter.setup };
  for (const { changes } of chapter.steps.slice(0, position)) {
    Object.assign(scene, { selected: undefined }, changes);
  }
  return { chapter, position, scene, step: chapter.steps[position] as Step | undefined };
}

export function moveLesson(progress: LearnProgress, move: Move, code = "") {
  const { chapter, position, step } = lessonAt(progress);
  if (!step) return { progress, error: "" };
  if (step.move !== move || (move === "submit" && code.trim().toUpperCase() !== lessonRoom)) {
    return { progress, error: step.hint };
  }
  const next = { ...progress, positions: [...progress.positions], completed: [...progress.completed] };
  next.positions[next.current] = position + 1;
  if (position + 1 === chapter.steps.length) next.completed[next.current] = true;
  return { progress: next, error: "" };
}

export function selectChapter(progress: LearnProgress, current: number, retry = false): LearnProgress {
  const positions = [...progress.positions];
  if (retry) positions[current] = 0;
  return { ...progress, current, positions };
}
