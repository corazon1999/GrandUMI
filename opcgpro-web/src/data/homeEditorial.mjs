// 首页策展内容。卡名、颜色、费用、卡图及可用状态统一从当前卡库读取。
export const HOME_HERO_CARDS = ["ST37-001", "ST38-001", "OP18-060"];

export const HOME_CARD_BATCHES = [
  {
    id: "op18-alt-art",
    name: "OP18 主卡集",
    sets: ["OP18"],
    cards: ["OP18-001", "OP18-005", "OP18-016", "OP18-046", "OP18-060", "OP18-097", "OP18-117"],
  },
  {
    id: "st37-st38",
    name: "ST37 / ST38 预组",
    sets: ["ST37", "ST38"],
    cards: ["ST37-001", "ST37-005", "ST37-006", "ST37-013", "ST38-001", "ST38-003", "ST38-008"],
  },
  {
    id: "eb06",
    name: "EB06 补充包",
    sets: ["EB06"],
    cards: ["EB06-001"],
  },
];

export const HOME_FEATURED_LEADERS = [
  { number: "OP14-001", approach: "红色进攻", description: "用低费角色先站稳场面，再把资源留给连续进攻。" },
  { number: "OP14-020", approach: "绿色剑士", description: "用佩罗娜和剑士积累场面，再让高费米霍克接管后期。" },
  { number: "ST38-001", approach: "蓝黑巴洛克", description: "用工作室成员组织手牌，留出回合用减费和解场扭转局面。" },
  { number: "OP18-060", approach: "紫黑构筑", description: "围绕领航效果安排资源，留足关键回合需要的咚。" },
  { number: "OP09-081", approach: "黑色压制", description: "围绕领航对登场效果的限制，安排双方的进攻时机。" },
  { number: "OP17-099", approach: "黄色生命", description: "围绕生命区的变化安排手牌和防守，给回合转换留出空间。" },
];

/** @type {{ id:string, title:string, leader:string, description:string, core:string[], entries:[string, number][] }[]} */
export const HOME_DECK_TEMPLATES = [
  {
    id: "alabasta-luffy",
    title: "阿拉巴斯坦路飞",
    leader: "ST37-001",
    description: "用低费阿拉巴斯坦角色铺场，再让路飞和艾斯在后续回合接力进攻。",
    core: ["OP18-002", "ST37-013", "ST37-007"],
    entries: [
      ["OP18-002", 4], ["OP18-004", 4], ["OP18-005", 4], ["OP18-007", 4], ["OP18-011", 4],
      ["OP18-013", 4], ["OP18-014", 4], ["OP18-017", 4], ["ST37-005", 4], ["ST37-007", 4],
      ["ST37-013", 4], ["ST37-015", 4], ["ST37-006", 2],
    ],
  },
  {
    id: "baroque-crocodile",
    title: "巴洛克工作室",
    leader: "ST38-001",
    description: "用低费成员展开，靠克洛克达尔、全周日和事件处理对手场面。",
    core: ["ST38-003", "ST38-008", "OP18-046"],
    entries: [
      ["OP18-044", 4], ["OP18-048", 4], ["OP18-049", 4], ["OP18-051", 4], ["OP18-053", 4],
      ["OP18-056", 4], ["OP18-057", 4], ["ST38-003", 4], ["ST38-004", 4], ["ST38-008", 4],
      ["ST38-011", 4], ["ST38-015", 4], ["OP18-046", 2],
    ],
  },
  {
    id: "green-mihawk",
    title: "绿色米霍克",
    leader: "OP14-020",
    description: "以棺船和低费剑士起步，靠佩罗娜过渡，用高费剑士建立优势。",
    core: ["OP14-033", "OP14-039", "OP14-119"],
    entries: [
      ["OP14-028", 4], ["OP14-029", 4], ["OP14-032", 4], ["OP14-033", 4], ["OP14-035", 4],
      ["OP14-036", 4], ["OP14-037", 4], ["OP14-039", 4], ["OP14-119", 4], ["OP12-026", 4],
      ["OP12-027", 4], ["OP12-034", 4], ["OP12-030", 2],
    ],
  },
];
