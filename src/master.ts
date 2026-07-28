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
  ...base("preparation", "altar", ["設営", "道具注文", "道具割り振り", "代理奉納書き", "幟書き", "五路財神書き", "中津地之産土手配", "壇木手配", "ペットボトル注文（仙丹茶用）"]),
  { key: "preparation:弁当注文", label: "弁当注文", period: "preparation", group: "operation", order: 13, optionLabel: "内容", optionRule: "multi", options: ["前日昼食", "当日朝食", "当日昼弁当"] },
  { key: "preparation:買い出し", label: "買い出し", period: "preparation", group: "operation", order: 15, optionLabel: "内容", optionRule: "multi", options: ["休憩用茶菓子購入", "打ち上げ用茶菓子購入", "その他"] },
  { key: "preparation:渉外", label: "渉外", period: "preparation", group: "operation", order: 16, optionLabel: "内容", optionRule: "multi", options: ["あいさつ回り", "お礼準備"] },
  ...base("preparation", "operation", ["会計（仮払い準備）", "警察・消防届け出", "花注文", "消耗品購入"], 10),
  ...base("preparation", "operation", ["中央手土産購入"], 17),
  ...base("preparation", "operation", ["レンタル手配", "花火手配", "ガス手配", "仮設トイレ手配", "トイレ汲み取り手配", "ごみ収集手配"], 20),
  ...base("preparation", "other", ["龍華水増量祈祷", "聖明王院TEL・FAX対応（前日・当日）"], 1),
  { key: "preparation:その他", label: "その他", period: "preparation", group: "other", order: 800 },
  ...specials("preparation"),

  ...base("previous_day", "ritual", ["主弁", "MC", "アナウンス", "儀式員", "媽祖様"], 1),
  ...base("previous_day", "altar", ["御神体動座", "設営", "音響", "護摩木積み上げ"], 1),
  { key: "previous_day:鳴り護摩", label: "鳴り護摩", period: "previous_day", group: "altar", order: 5, optionLabel: "壇", optionRule: "single", options: nariAltars, option2Label: "役目", option2Rule: "multi", option2s: nariRoles },
  ...base("previous_day", "altar", ["銀行", "道具販売", "代理奉納書き", "仙丹茶"], 6),
  ...base("previous_day", "operation", ["接待", "国父代行アテンド", "膳食", "直会", "感謝の誠", "救護", "受付案内", "送迎ドライバー"], 1),
  ...base("previous_day", "other", ["祈願会（司会）", "前夜祭イベント", "神仙会"], 1),
  { key: "previous_day:その他", label: "その他", period: "previous_day", group: "other", order: 800 },
  ...specials("previous_day"),

  ...base("event_day", "ritual", ["主弁", "MC", "アナウンス", "儀式員", "三神"], 1),
  { key: "event_day:明王様依代", label: "明王様依代", period: "event_day", group: "ritual", order: 6, optionLabel: "明王様", optionRule: "single", options: myo },
  ...base("event_day", "ritual", ["弥勒様", "恵比寿様", "ありが鯛", "獅子舞"], 7),
  { key: "event_day:金剛甘露祈祷", label: "金剛甘露祈祷", period: "event_day", group: "ritual", order: 11, optionLabel: "役目", optionRule: "single", options: [any, "主弁", "祓い"] },
  ...base("event_day", "ritual", ["甘露壇"], 12),
  ...base("event_day", "altar", ["御神体動座", "設営", "音響", "護摩木積み上げ"], 1),
  { key: "event_day:鳴り護摩", label: "鳴り護摩", period: "event_day", group: "altar", order: 5, optionLabel: "壇", optionRule: "single", options: nariAltars, option2Label: "役目", option2Rule: "multi", option2s: nariRoles },
  ...base("event_day", "altar", ["銀行", "道具販売", "招財玉", "明王札", "特別祈祷"], 6),
  { key: "event_day:泉珠卜占", label: "泉珠卜占", period: "event_day", group: "altar", order: 11, optionLabel: "内容", optionRule: "single", options: ["受付", "卜占士"] },
  { key: "event_day:おみくじ", label: "おみくじ", period: "event_day", group: "altar", order: 12, optionLabel: "内容", optionRule: "single", options: [any, "華みくじ", "供養みくじ"] },
  ...base("event_day", "altar", ["星の子", "仙丹茶", "中津地之産土", "大仏殿巡り", "出店"], 13),
  ...base("event_day", "operation", ["接待", "国父代行アテンド", "受付案内", "弁当配布", "感謝の誠", "救護", "送迎ドライバー", "得道儀式", "朝食引き取り", "直会", "打ち上げ準備", "神仙会"], 1),
  { key: "event_day:その他", label: "その他", period: "event_day", group: "other", order: 800 },
  ...specials("event_day"),

  ...base("after", "operation", ["渉外（あいさつ回り）", "売上報告書作成", "会計（精算・送金）"], 1),
  { key: "after:その他", label: "その他", period: "after", group: "other", order: 800 },
  ...specials("after")
];
