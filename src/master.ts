export const EVENT_NAME = "第32回八大明王護摩供";
export const PREVIOUS_DAY = "2027年5月15日(土)";
export const EVENT_DAY = "2027年5月16日(日)";

export const periods = [
  { key: "preparation", label: "事前" },
  { key: "previous_day", label: "前日" },
  { key: "event_day", label: "当日" },
  { key: "after", label: "事後" }
] as const;

export const groups = [
  { key: "ritual", label: "儀式関連" },
  { key: "altar", label: "護摩壇まわり" },
  { key: "operation", label: "運営" },
  { key: "other", label: "その他" }
] as const;

export const externalSeiinGroups = [
  { name: "聖玄武院", denokai: ["泉珠江別準総壇", "泉珠札幌準総壇", "泉珠十勝準総壇", "泉珠朱雀準総壇"] },
  { name: "聖地蔵院", denokai: ["泉珠青森伝道会", "泉珠岩手伝道会", "泉珠宮城伝道会", "泉珠秋田伝道会", "泉珠月山準総壇", "泉珠最上川準総壇", "泉珠庄内準総壇", "泉珠福島伝道会"] },
  { name: "聖明王院", denokai: ["泉珠埼玉準公壇", "泉珠千葉準総壇", "泉珠大江戸準総壇", "泉珠羽田準総壇", "泉珠お台場準総壇", "泉珠かながわ準総壇", "泉珠山梨伝道会"] },
  { name: "聖地空院", denokai: ["泉珠信州伝道会", "泉珠新潟公壇"] },
  { name: "聖宝珠院", denokai: ["泉珠北陸公壇", "泉珠長良川準総壇", "泉珠濃尾準総壇", "泉珠飛騨南準総壇", "泉珠飛騨道山準総壇", "泉珠飛騨のりくら準総壇", "泉珠富士山準総壇", "泉珠駿天準総壇", "泉珠愛知東準総壇", "泉珠愛北準総壇", "泉珠愛西準総壇", "泉珠三重北準総壇", "泉珠三重陽光台準総壇", "泉珠松阪準総壇", "泉珠三重一志準総壇", "泉珠笑円準総壇", "泉珠伊勢あおぞら準総壇"] },
  { name: "聖北斗院", denokai: ["泉珠滋賀伝道会", "泉珠京都伝道会", "泉珠大阪中央準総壇", "泉珠大阪南準総壇", "泉珠三田準総壇", "泉珠神戸準総壇", "泉珠奈良伝道会"] },
  { name: "聖妙善院", denokai: ["泉珠鳥取伝道会", "泉珠島根伝道会", "泉珠岡山北大楽伝道会", "泉珠広島伝道会", "泉珠山口伝道会", "泉珠徳島伝道会", "泉珠阿南伝道会", "泉珠さぬき西準総壇", "泉珠さぬき東準総壇", "泉珠石鎚準総壇", "泉珠鬼北準総壇", "泉珠宇和島宇和海準総壇", "泉珠土佐伝道会", "泉珠悠弥伝道会"] },
  { name: "聖天守院", denokai: ["泉珠福岡公壇", "泉珠佐賀伝道会", "泉珠長崎伝道会", "泉珠熊本伝道会", "泉珠宮崎中央準総壇", "泉珠宮崎西準総壇", "宮崎北伝道会", "泉珠鹿児島中央準総壇", "泉珠鹿児島桜島準総壇"] },
  { name: "聖紫光院", denokai: ["泉珠かりゆし準総壇", "泉珠ニライ準総壇"] },
  { name: "玉皇山弥勒寺", denokai: [] }
];

export type PeriodKey = (typeof periods)[number]["key"];

type OptionRule = "single" | "multi";

export type Department = {
  key: string;
  label: string;
  period: PeriodKey;
  group: string;
  order: number;
  optionLabel?: string;
  optionRule?: OptionRule;
  options?: string[];
  option2Label?: string;
  option2Rule?: OptionRule;
  option2s?: string[];
  special?: "participation_only" | "undecided";
};

const any = "どれでも可";
const myo = [
  any,
  "不動明王",
  "大威徳明王（東京）",
  "降三世明王（神奈川）",
  "軍荼利明王（埼玉）",
  "大輪明王（静岡）",
  "金剛夜叉明王（山梨）",
  "孔雀明王（栃木）",
  "馬頭明王（群馬）",
  "愛染明王（茨城）",
  "無能勝明王（千葉）"
];
const nariAltars = [any, "木", "火", "土", "金", "水"];
const nariRoles = [any, "斎主", "補佐", "霊査"];
const ritualMemberTypes = ["乾", "坤"];

const base = (period: PeriodKey, group: string, labels: string[], start = 1): Department[] =>
  labels.map((label, i) => ({ key: `${period}:${label}`, label, period, group, order: start + i }));

const specials = (period: PeriodKey): Department[] => {
  if (period === "preparation" || period === "after") return [];
  return [
  { key: `${period}:参加のみ`, label: "参加のみ", period, group: "other", order: 900, special: "participation_only" },
  { key: `${period}:未定`, label: "未定", period, group: "other", order: 901, special: "undecided" }
  ];
};

export const departments: Department[] = [
  { key: "preparation:渉外", label: "渉外", period: "preparation", group: "operation", order: 1, optionLabel: "内容", optionRule: "multi", options: ["ごあいさつ品準備", "あいさつ回り"] },
  { key: "preparation:運搬", label: "運搬", period: "preparation", group: "operation", order: 2, optionLabel: "内容", optionRule: "multi", options: ["物品", "御神体・媽祖様動座"] },
  ...base("preparation", "operation", ["設営"], 3),
  { key: "preparation:道具", label: "道具", period: "preparation", group: "operation", order: 4, optionLabel: "内容", optionRule: "multi", options: ["注文", "割り振り"] },
  ...base("preparation", "operation", ["代理奉納書き(聖院)", "幟書き", "五路財神書き"], 5),
  { key: "preparation:各種手配", label: "各種手配", period: "preparation", group: "operation", order: 8, optionLabel: "内容", optionRule: "multi", options: ["産土", "壇木", "花火", "レンタル品", "ガス", "仮設トイレ", "トイレ汲み取り", "ごみ収集"] },
  { key: "preparation:弁当注文", label: "弁当注文", period: "preparation", group: "operation", order: 9, optionLabel: "内容", optionRule: "multi", options: ["前日昼食", "当日朝食", "当日昼弁当"] },
  { key: "preparation:各種注文", label: "各種注文", period: "preparation", group: "operation", order: 10, optionLabel: "内容", optionRule: "multi", options: ["花", "御神水", "ペットボトル"] },
  { key: "preparation:各署届け出", label: "各署届け出", period: "preparation", group: "operation", order: 11, optionLabel: "届け出先", optionRule: "multi", options: ["警察", "消防署"] },
  { key: "preparation:各種購入", label: "各種購入", period: "preparation", group: "operation", order: 12, optionLabel: "内容", optionRule: "multi", options: ["中央手土産", "他聖院お礼", "消耗品", "休憩用茶菓子", "打ち上げ用茶菓子"] },
  ...base("preparation", "operation", ["駐車場割り当て", "龍華水増量祈祷"], 13),
  { key: "preparation:会計(仮払い準備)", label: "会計(仮払い準備)", period: "preparation", group: "operation", order: 15 },
  { key: "preparation:聖院TEL・FAX 対応(前日・当日)", label: "聖院TEL・FAX 対応(前日・当日)", period: "preparation", group: "operation", order: 16, optionLabel: "対応日", optionRule: "multi", options: ["前日", "当日"] },
  { key: "preparation:その他", label: "その他", period: "preparation", group: "other", order: 800 },
  ...specials("preparation"),

  ...base("previous_day", "altar", ["運搬", "設営", "音響", "護摩木積み上げ"], 1),
  { key: "previous_day:媽祖様受け入れ", label: "媽祖様受け入れ", period: "previous_day", group: "ritual", order: 4, optionLabel: "内容", optionRule: "multi", options: ["奉賀金受付", "お迎えの儀"] },
  ...base("previous_day", "other", ["祈願会(司会)"], 5),
  ...base("previous_day", "operation", ["休憩準備", "昼食配布", "代理奉納書き", "国父代行アテンド", "接待", "仙丹茶", "銀行", "道具販売", "受付案内", "感謝の誠"], 6),
  ...base("previous_day", "ritual", ["主弁", "MC", "アナウンス"], 16),
  { key: "previous_day:儀式員", label: "儀式員", period: "previous_day", group: "ritual", order: 19, optionLabel: "種別", optionRule: "single", options: ritualMemberTypes },
  { key: "previous_day:鳴り護摩", label: "鳴り護摩", period: "previous_day", group: "altar", order: 20, optionLabel: "壇", optionRule: "single", options: nariAltars, option2Label: "役目", option2Rule: "multi", option2s: nariRoles },
  ...base("previous_day", "operation", ["膳食", "救護", "駐車場", "送迎ドライバー"], 21),
  { key: "previous_day:前夜祭イベント", label: "前夜祭イベント", period: "previous_day", group: "other", order: 25, optionLabel: "内容", optionRule: "multi", options: ["企画", "司会"] },
  ...base("previous_day", "other", ["神仙会"], 26),
  { key: "previous_day:その他", label: "その他", period: "previous_day", group: "other", order: 800 },
  { key: "previous_day:フリー", label: "フリー", period: "previous_day", group: "other", order: 801 },
  ...specials("previous_day"),

  ...base("event_day", "ritual", ["設営", "音響", "護摩木積み上げ"], 1),
  { key: "event_day:朝食引き取り", label: "朝食", period: "event_day", group: "operation", order: 4, optionLabel: "内容", optionRule: "multi", options: ["引き取り", "配布"] },
  ...base("event_day", "operation", ["国父代行アテンド", "接待", "飾り付け"], 5),
  ...base("event_day", "ritual", ["主弁", "MC", "アナウンス", "三神"], 8),
  { key: "event_day:明王様依代", label: "明王様依代", period: "event_day", group: "ritual", order: 12, optionLabel: "明王様", optionRule: "single", options: myo },
  { key: "event_day:儀式員", label: "儀式員", period: "event_day", group: "ritual", order: 13, optionLabel: "種別", optionRule: "single", options: ritualMemberTypes },
  ...base("event_day", "ritual", ["弥勒様", "恵比寿様", "ありが鯛", "獅子舞"], 14),
  { key: "event_day:泉珠農業師", label: "泉珠農業師", period: "event_day", group: "ritual", order: 18, optionLabel: "内容", optionRule: "multi", options: ["金剛甘露祈祷", "甘露壇", "泉珠農協"] },
  { key: "event_day:鳴り護摩", label: "鳴り護摩", period: "event_day", group: "altar", order: 19, optionLabel: "壇", optionRule: "single", options: nariAltars, option2Label: "役目", option2Rule: "multi", option2s: nariRoles },
  ...base("event_day", "operation", ["受付案内", "弁当配布"], 20),
  ...base("event_day", "altar", ["大仏殿巡り", "銀行", "道具販売", "特別祈祷"], 22),
  ...base("event_day", "operation", ["得道儀式"], 26),
  ...base("event_day", "altar", ["星の子"], 27),
  { key: "event_day:泉珠卜占", label: "泉珠卜占", period: "event_day", group: "altar", order: 28, optionLabel: "内容", optionRule: "single", options: ["受付", "卜占士"] },
  { key: "event_day:おみくじ", label: "おみくじ", period: "event_day", group: "altar", order: 29, optionLabel: "内容", optionRule: "single", options: [any, "華みくじ", "供養みくじ"] },
  ...base("event_day", "altar", ["招財玉", "明王札", "仙丹茶", "中津地之産土"], 30),
  ...base("event_day", "operation", ["感謝の誠", "救護", "駐車場", "送迎ドライバー", "神仙会"], 34),
  { key: "event_day:打ち上げ", label: "打ち上げ", period: "event_day", group: "operation", order: 39, optionLabel: "内容", optionRule: "multi", options: ["準備", "司会"] },
  { key: "event_day:フリー", label: "フリー", period: "event_day", group: "other", order: 40 },
  ...base("event_day", "altar", ["出店"], 41),
  { key: "event_day:その他", label: "その他", period: "event_day", group: "other", order: 800 },
  ...specials("event_day"),

  { key: "after:運搬", label: "運搬", period: "after", group: "operation", order: 1, optionLabel: "内容", optionRule: "multi", options: ["物品", "御神体・媽祖様動座"] },
  ...base("after", "operation", ["渉外（あいさつ回り）", "売上報告書作成", "会計（精算・送金）"], 2),
  { key: "after:その他", label: "その他", period: "after", group: "other", order: 800 },
  ...specials("after")
];
