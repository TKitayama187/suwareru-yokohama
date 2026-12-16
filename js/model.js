/**
 * 降車の集まり方（階段・乗換口・出口）に基づく号車別着座モデル。
 * 駅データは data/stations.json。リアルタイム空席ではない。着席は保証しない。
 *
 * v4: 主指標は「町田で座れる見込み」。新横浜のあとは参考値。
 * 早い便は降車の時刻係数で町田などの降りやすさを下げる（11/19の観測に基づくヒューリスティック）。
 * v5: 駅ごとの見通しに「立ち客の多さ」を表示。校正値は据え置き（12/2の4号車記録は方向を支持）。
 * v6: 小さな校正を2つ追加（どちらも観測2件に基づく仮の補正。基準の7号車50%は動かさない）。
 *   (1) 東神奈川止まりの列車（8:14・8:28）は、横浜・大船まで行く人が乗ってこないぶん
 *       立ち客の競争が弱いとみて、町田以降の着席見込みに TERMINATING_BOOST（+4pt）を足す。
 *       根拠: 2026-12-03（8:14・3号車）は大口で立ち客が約10人、町田で着席。8:20との比較は1件のみ。
 *   (2) 3号車は 12/3（8:14）と 12/9（8:20）の2日とも町田〜長津田で着席でき、大口で約10人立ち。
 *       CAR_GAIN_BIAS で3号車の町田までの上がり幅だけ少し増やし、44%→約47%にする。
 *       4号車は 11/17・12/2 とも町田で空席なしのため据え置き（低いまま）。
 */
export const USUAL_CAR = 7;
export const TRANSFER_CAR_YOKOHAMA = 7;
export const TRANSFER_CAR_KEIHIN = 9;

/** 停車駅（相模原→東神奈川）。時刻は列車ごとに上書きする。 */
export const STOP_NAMES = [
  "相模原", "矢部", "淵野辺", "古淵", "町田", "成瀬", "長津田", "十日市場",
  "中山", "鴨居", "小机", "新横浜", "菊名", "大口", "東神奈川"
];

export const TRAINS = {
  "710": {
    id: "710",
    label: "7:10",
    trainNo: "712K",
    type: "普通",
    dest: "磯子",
    destNote: "東神奈川から根岸線へ直通。川崎へはここで降りる",
    depSagamihara: "7:10",
    arrHigashiKanagawa: "7:53",
    arrNote: "時刻表上の東神奈川発は7:53。着は約1分前の推定",
    official: true,
    stops: [
      ["相模原", "7:10"], ["矢部", "7:13"], ["淵野辺", "7:15"], ["古淵", "7:18"],
      ["町田", "7:21"], ["成瀬", "7:25"], ["長津田", "7:28"], ["十日市場", "7:31"],
      ["中山", "7:34"], ["鴨居", "7:37"], ["小机", "7:41"], ["新横浜", "7:43"],
      ["菊名", "7:46"], ["大口", "7:49"], ["東神奈川", "7:53"]
    ],
    keihinOptions: [
      { time: "7:55", dest: "大宮方面", note: "着後約2分。乗り継ぎがギリギリの可能性" },
      { time: "7:59", dest: "大宮方面", note: "着後約6分。乗換階段なら間に合う目安" },
      { time: "8:05", dest: "大宮方面", note: "余裕を見るならこちら" }
    ]
  },
  "814": {
    id: "814",
    label: "8:14",
    trainNo: "722K",
    type: "普通",
    dest: "東神奈川",
    destNote: "この駅止まり",
    depSagamihara: "8:14",
    arrHigashiKanagawa: "8:57",
    arrNote: "時刻表上の東神奈川は8:57（終点）",
    official: true,
    stops: [
      ["相模原", "8:14"], ["矢部", "8:17"], ["淵野辺", "8:19"], ["古淵", "8:22"],
      ["町田", "8:25"], ["成瀬", "8:28"], ["長津田", "8:31"], ["十日市場", "8:34"],
      ["中山", "8:38"], ["鴨居", "8:41"], ["小机", "8:44"], ["新横浜", "8:48"],
      ["菊名", "8:50"], ["大口", "8:54"], ["東神奈川", "8:57"]
    ],
    keihinOptions: [
      { time: "9:03", dest: "南浦和", note: "着後約6分。乗換階段なら間に合う目安" },
      { time: "9:11", dest: "赤羽", note: "余裕を見るならこちら" },
      { time: "9:16", dest: "大宮方面", note: "普通" }
    ]
  },
  "820": {
    id: "820",
    label: "8:20",
    trainNo: "800K",
    type: "普通",
    dest: "大船",
    destNote: "東神奈川から根岸線へ直通。川崎へはここで降りる",
    depSagamihara: "8:20",
    arrHigashiKanagawa: "9:03",
    arrNote: "時刻表上の東神奈川発は9:03。着は約1分前の推定",
    official: true,
    stops: [
      ["相模原", "8:20"], ["矢部", "8:22"], ["淵野辺", "8:24"], ["古淵", "8:27"],
      ["町田", "8:31"], ["成瀬", "8:34"], ["長津田", "8:37"], ["十日市場", "8:40"],
      ["中山", "8:43"], ["鴨居", "8:46"], ["小机", "8:50"], ["新横浜", "8:53"],
      ["菊名", "8:55"], ["大口", "8:59"], ["東神奈川", "9:03"]
    ],
    keihinOptions: [
      { time: "9:11", dest: "赤羽", note: "発9:03の直後は乗り継ぎがギリギリの可能性" },
      { time: "9:16", dest: "大宮方面", note: "普通" },
      { time: "9:20", dest: "南浦和", note: "余裕を見るならこちら" }
    ]
  },
  "828": {
    id: "828",
    label: "8:28",
    trainNo: "802K",
    type: "普通",
    dest: "東神奈川",
    destNote: "この駅止まり",
    depSagamihara: "8:28",
    arrHigashiKanagawa: "9:14",
    arrNote: "時刻表上の東神奈川は9:14（終点）",
    official: true,
    stops: [
      ["相模原", "8:28"], ["矢部", "8:31"], ["淵野辺", "8:33"], ["古淵", "8:36"],
      ["町田", "8:41"], ["成瀬", "8:44"], ["長津田", "8:47"], ["十日市場", "8:50"],
      ["中山", "8:54"], ["鴨居", "8:57"], ["小机", "9:01"], ["新横浜", "9:05"],
      ["菊名", "9:07"], ["大口", "9:11"], ["東神奈川", "9:14"]
    ],
    keihinOptions: [
      { time: "9:16", dest: "大宮方面", note: "着後約2分。乗り継ぎがギリギリの可能性" },
      { time: "9:20", dest: "南浦和", note: "着後約6分。乗換階段なら間に合う目安" },
      { time: "9:25", dest: "大宮方面", note: "余裕を見るならこちら" }
    ]
  }
};

/** 画面上の列車ボタンの順 */
export const TRAIN_ORDER = ["710", "814", "820", "828"];

/** 時刻ずらしの基準（各駅停車の間隔の目安）。8:14 東神奈川行き。 */
const BASE_STOPS = TRAINS["814"].stops;

export const KEIHIN = {
  cars: 10,
  womenOnly: "平日朝の北行は3号車が女性専用車（時間帯による）",
  boardHint: [
    { cars: [9], title: "乗換最短", text: "横浜線7号車の乗換専用階段は、京浜東北・北行（4番線）の9号車付近に出る。" },
    { cars: [7, 8], title: "乗換と改札の中間", text: "EV（7）・ES（8）。乗換階段から1〜2両。川崎の北改札にも近い。" },
    { cars: [5, 6], title: "川崎・中央南改札向き", text: "東神奈川の改札階段寄り。川崎では中央南改札・京急方面の目安。" }
  ]
};

export let CONFIG = null;

export async function initModel() {
  if (CONFIG) return CONFIG;
  const url = new URL("../data/stations.json", import.meta.url);
  if (typeof process !== "undefined" && !globalThis.document) {
    const { readFileSync } = await import("node:fs");
    const { fileURLToPath } = await import("node:url");
    CONFIG = JSON.parse(readFileSync(fileURLToPath(url), "utf8"));
    return CONFIG;
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error("stations.json を読めませんでした");
  CONFIG = await res.json();
  return CONFIG;
}

export function stationByName(name) {
  return CONFIG.stations.find((s) => s.name === name);
}

export function parseTimeToMinutes(t) {
  const m = String(t).trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

export function formatMinutes(mins) {
  const n = ((mins % (24 * 60)) + 24 * 60) % (24 * 60);
  const h = Math.floor(n / 60);
  const m = n % 60;
  return `${h}:${String(m).padStart(2, "0")}`;
}

/**
 * 相模原発時刻に対する「降車の多さ」の目安。
 * ピーク（8:00〜8:40、校正対象の 8:14・8:20・8:28）を 1.0。
 * 7:00 以前は 0.4、7:10 は約 0.5（2026-11-19: 町田のドア付近降車が1名、新横浜も空かず）。
 * ヒューリスティックであり、実測の代替ではない。乗車指数には掛けない。
 */
export function alightTimeFactor(depHHmm) {
  const minutes = parseTimeToMinutes(depHHmm);
  if (minutes == null) return 1;
  const peakStart = 8 * 60;
  const peakEnd = 8 * 60 + 40;
  if (minutes >= peakStart && minutes <= peakEnd) return 1;
  if (minutes < peakStart) {
    const t0 = 7 * 60;
    if (minutes <= t0) return 0.4;
    return 0.4 + 0.6 * (minutes - t0) / (peakStart - t0);
  }
  const t1 = 9 * 60 + 30;
  if (minutes >= t1) return 0.7;
  return 1 - 0.3 * (minutes - peakEnd) / (t1 - peakEnd);
}

function shiftedStops(depHHmm) {
  const base0 = parseTimeToMinutes(BASE_STOPS[0][1]);
  const dep = parseTimeToMinutes(depHHmm);
  const delta = dep - base0;
  return BASE_STOPS.map(([name, t]) => [name, formatMinutes(parseTimeToMinutes(t) + delta)]);
}

/** プリセットまたは「tHHMM」（例 t0735）の仮想列車を返す */
export function getTrain(trainId) {
  if (TRAINS[trainId]) return TRAINS[trainId];
  const m = String(trainId || "").match(/^t(\d{2})(\d{2})$/);
  if (!m) return TRAINS["814"];
  const dep = `${Number(m[1])}:${m[2]}`;
  const stops = shiftedStops(dep);
  const arr = stops[stops.length - 1][1];
  return {
    id: trainId,
    label: dep,
    trainNo: "",
    type: "普通",
    dest: "東神奈川方面",
    destNote: "行き先と正確な時刻は公式時刻表で確認してください（停車時刻は8:14発の間隔をずらした目安）",
    depSagamihara: dep,
    arrHigashiKanagawa: arr,
    arrNote: `東神奈川着 ${arr} は目安。公式時刻表で確認してください`,
    official: false,
    estimatedTimes: true,
    stops,
    keihinOptions: []
  };
}

export function isKnownTrainId(id) {
  if (TRAINS[id]) return true;
  return /^t\d{4}$/.test(String(id || ""));
}

export function trainTimeFactor(trainId) {
  return alightTimeFactor(getTrain(trainId).depSagamihara);
}

/** 号車への重みを、隣接へのにじみと下限を入れて正規化 */
export function normalizeWeights(weightMap) {
  const w = Array(9).fill(0);
  for (const [c, v] of Object.entries(weightMap || {})) w[Number(c)] = Number(v) || 0;
  const mixed = Array(9).fill(0);
  for (let c = 1; c <= 8; c++) {
    mixed[c] = 0.035 + w[c];
    if (c > 1) mixed[c] += 0.22 * w[c - 1];
    if (c < 8) mixed[c] += 0.22 * w[c + 1];
  }
  const sum = mixed.slice(1).reduce((a, b) => a + b, 0);
  return mixed.map((x) => x / sum);
}

/** その駅で、乗換客と出口客を合成した「降車の集まりやすさ」（合計1） */
export function alightShare(station, car) {
  const t = normalizeWeights(station.transferCars);
  const e = normalizeWeights(station.exitCars);
  const clustered = (station.transferShare || 0) * t[car] + (station.exitShare || 1) * e[car];
  const u = station.uniformWalk ?? 0.18;
  return (1 - u) * clustered + u / 8;
}

export function topAlightCars(station, n = 3) {
  return [1, 2, 3, 4, 5, 6, 7, 8]
    .map((car) => ({ car, share: alightShare(station, car) }))
    .sort((a, b) => b.share - a.share)
    .slice(0, n);
}

/**
 * v6: 東神奈川止まりの列車（行き先が「東神奈川」の公式便。8:14・8:28）に足す着席見込み（町田以降）。
 * 横浜・大船方面へ行く人が避けるため立ち客が少ない、という仮説。+3〜5ptの下限の+3pt。7号車の基準50%を大きく動かさないため。
 * 7号車の校正（町田50%）は直通便の8:20を基準にしており、止まり便はそれより高く出る。
 */
export const TERMINATING_BOOST = 0.03;

export function terminatesAtHigashiKanagawa(trainId) {
  const t = getTrain(trainId);
  return Boolean(t.official && t.dest === "東神奈川");
}

/**
 * v6: 号車ごとの上がり幅の補正（1.0が補正なし）。観測2件による小さな補正のみ。
 * 3号車: 12/3・12/9とも着席、大口で約10人立ち。→ 1.2（町田で約+3pt）
 */
export const CAR_GAIN_BIAS = {};

/**
 * v10: 3号車の記録による校正（ピーク帯）。
 * 3号車は4回乗車し、町田で座れたのは1回（12/3）。12/9・12/10・12/14は町田で席が空いても取れず、長津田で着席。
 * 長津田まで（町田を含む）は4回中4回着席。
 * 町田: v6の上方修正を外したうえで、記録に寄せてさらに下げる。一様事前分布での平均 (1+1)/(4+2)=33%、
 *       モデル（補正なし約44%）を2回分の事前情報として混ぜると約36%。8:20で約35%、止まり便は+3ptで約38%。
 * 長津田まで: (4+1)/(4+2)=83%。モデル値との差を長津田以降に足す。
 */
export const CAR3_OBS = {
  machidaDrop: 0.087,
  nagatsutaTarget: 0.83,
  note: "3号車 4回: 町田1回、長津田まで4回"
};

function clamp01(x) {
  return Math.max(0.04, Math.min(0.84, x));
}

/**
 * 未校正の増分を積み、7号車が町田で50%・新横浜で70%になるよう
 * 町田までとそれ以降で別スケールを掛ける（全号車共通）。
 * スケールはピーク帯（時刻係数 1）で決める。
 */
function scalesForCalibration() {
  const targetM = CONFIG.calibration.afterMachida;
  const targetS = CONFIG.calibration.afterShinYokohama;
  const raw = simulate(USUAL_CAR, 1, 1, 1);
  const p0 = raw.find((s) => s.name === "相模原").p;
  const pM = raw.find((s) => s.name === "町田").p;
  const k1 = pM - p0 > 0.001 ? (targetM - p0) / (pM - p0) : 1;
  const mid = simulate(USUAL_CAR, k1, 1, 1);
  const pM1 = mid.find((s) => s.name === "町田").p;
  const pS1 = mid.find((s) => s.name === "新横浜").p;
  let k2 = pS1 - pM1 > 0.001 ? (targetS - pM1) / (pS1 - pM1) : 1;
  // 新横浜の階段から外れる7号車を無理に70%へ持っていく過大スケールはしない
  k2 = Math.max(0.5, Math.min(2.8, k2));
  return { k1, k2, p0 };
}

/**
 * 立ち客の競争：階段に近い号車は降りる人も多いが、乗ってくる人（＝空いた席を待つ立ち客）も
 * 多い。それまでの駅で各号車に乗った人の累積から「席を取り合う相手の多さ」を出し、
 * 空いた席が自分に回る割合をその分だけ下げる。
 * 11/17の実測（8:20、4号車で町田・新横浜とも空席0）で、強さ COMPETITION_ALPHA を決めた。
 */
export let COMPETITION_ALPHA = 3;
export function setAlpha(a) { COMPETITION_ALPHA = a; }

function crowdRelative(stationsSoFar, car) {
  const per = (c) =>
    stationsSoFar.reduce((sum, st) => sum + (st.morningBoardIndex || 0) * alightShare(st, c), 0) + 4;
  let mean = 0;
  for (let c = 1; c <= 8; c++) mean += per(c) / 8;
  return per(car) / mean;
}

function stepGain(st, car, p, soFar = [], alightFactor = 1) {
  // 終点での降車は「座れたまま到着したか」を変えない（乗換のために降りる）。
  if (st.name === "東神奈川") return 0;
  const a = (st.morningAlightIndex || 0) * alightFactor * alightShare(st, car);
  const b = (st.morningBoardIndex || 0) * alightShare(st, car);
  const net = a - 0.4 * b;
  // 空いている号車を逆に持ち上げる根拠（実測）はまだないので、混む号車を下げる方向だけに使う
  const competition = Math.max(1, Math.pow(crowdRelative([...soFar, st], car), COMPETITION_ALPHA));
  const gain = (Math.max(0, net) * 0.0042 * (1 - p)) / competition;
  const fill = b > a ? 0.08 * ((b - a) / (b + 8)) * p : 0;
  return gain - fill;
}

function simulate(car, k1, k2, alightFactor = 1) {
  const start = stationByName("相模原");
  const boardShare = alightShare(start, car);
  let p = clamp01(0.30 - 0.55 * boardShare);
  if (car === 8) p += 0.03;
  const out = [];
  let afterMachida = false;
  const soFar = [];
  for (const st of CONFIG.stations) {
    if (st.name === "相模原") {
      soFar.push(st);
      out.push({ name: st.name, p, rawGain: 0 });
      continue;
    }
    const g = stepGain(st, car, p, soFar, alightFactor) * (CAR_GAIN_BIAS[car] ?? 1);
    soFar.push(st);
    const k = afterMachida ? k2 : k1;
    p = clamp01(p + k * g);
    out.push({ name: st.name, p, rawGain: k * g });
    if (st.name === "町田") afterMachida = true;
  }
  return out;
}

export function carJourney(trainId, car) {
  const train = getTrain(trainId);
  const { k1, k2 } = scalesForCalibration();
  const factor = alightTimeFactor(train.depSagamihara);
  const sim = simulate(car, k1, k2, factor);
  if (terminatesAtHigashiKanagawa(trainId)) {
    // 町田以降の確率に一律で足す（淵野辺・古淵までは据え置き）
    let after = false;
    for (const row of sim) {
      if (row.name === "町田") after = true;
      if (after) row.p = clamp01(row.p + TERMINATING_BOOST);
    }
  }
  if (car === 3) {
    // v10: 町田・成瀬は下げ、長津田以降は記録（4回中4回）に合わせて上げる。早い便は時刻係数のぶんだけ弱める
    const f = Math.max(0, Math.min(1, factor));
    const baseN = sim.find((r) => r.name === "長津田").p;
    const lift = Math.max(0, CAR3_OBS.nagatsutaTarget - baseN) * f;
    let stage = 0;
    for (const row of sim) {
      if (row.name === "町田") stage = 1;
      if (row.name === "長津田") stage = 2;
      if (stage === 1) row.p = clamp01(row.p - CAR3_OBS.machidaDrop * f);
      if (stage === 2) row.p = clamp01(row.p + lift);
    }
  }
  const timeOf = Object.fromEntries(train.stops);
  const soFar = [];
  return sim.map((row) => {
    const st = stationByName(row.name);
    soFar.push(st);
    let source = "estimate";
    if (car === USUAL_CAR && row.name === "町田" && factor === 1) source = "user";
    if (car === USUAL_CAR && row.name === "新横浜" && factor === 1) source = "user-direction";
    if (car === 3 && row.name === "町田" && factor === 1) source = "car3-obs";
    if (car === 3 && row.name === "長津田" && factor === 1) source = "car3-obs-n";
    const pt = point(st, timeOf[row.name], row.p, row.rawGain, source, car, soFar);
    pt.alightFactor = factor;
    return pt;
  });
}

export function crowdAtStation(stationName) {
  const soFar = [];
  for (const st of CONFIG.stations) {
    soFar.push(st);
    if (st.name === stationName) break;
  }
  return [1, 2, 3, 4, 5, 6, 7, 8].map((c) => crowdRelative(soFar, c));
}

function point(st, time, p, gain, source, car, soFar = [st]) {
  const crowd = [1, 2, 3, 4, 5, 6, 7, 8].map((c) => crowdRelative(soFar, c));
  return {
    name: st.name,
    time,
    role: st.role === "ride" ? "乗車" : "",
    p,
    mark: probToMark(p),
    source,
    gain,
    why: st.why,
    transferShare: st.transferShare,
    exitShare: st.exitShare,
    transferTargets: st.transferTargets || [],
    exitTargets: st.exitTargets || [],
    topCars: topAlightCars(st, 4),
    shares: [1, 2, 3, 4, 5, 6, 7, 8].map((c) => alightShare(st, c)),
    crowd,
    access: st.access,
    isFocusCarHot: alightShare(st, car) >= 0.14,
    isFocusCarCrowded: crowd[car - 1] >= 1.12
  };
}

export function probToMark(p) {
  const r = Math.round(p * 100) / 100;
  if (r >= 0.68) return "◎";
  if (r >= 0.5) return "○";
  if (r >= 0.32) return "△";
  return "×";
}

export function markLabel(mark) {
  return { "◎": "かなり狙える", "○": "半々くらい", "△": "立ちがち", "×": "厳しい" }[mark];
}

export function allCars(trainId) {
  const factor = trainTimeFactor(trainId);
  return [1, 2, 3, 4, 5, 6, 7, 8].map((car) => {
    const journey = carJourney(trainId, car);
    const at = Object.fromEntries(journey.map((s) => [s.name, s]));
    return {
      car,
      usual: car === USUAL_CAR,
      journey,
      alightFactor: factor,
      atBoard: at["相模原"],
      atMachida: at["町田"],
      atNagatsuta: at["長津田"],
      atShinYokohama: at["新横浜"],
      atKikuna: at["菊名"],
      atArrive: at["東神奈川"],
      transferWalk: transferWalk(car)
    };
  });
}

export function transferWalk(car) {
  const dist = Math.abs(car - TRANSFER_CAR_YOKOHAMA);
  if (dist === 0) return { minutes: 2, label: "乗換専用階段の目の前", rank: "best" };
  if (dist === 1) return { minutes: 3, label: "乗換階段まで約1両", rank: "good" };
  if (dist === 2) return { minutes: 4, label: "改札階段・EV経由が近い", rank: "ok" };
  return { minutes: 5, label: "ホームを数両歩く", rank: "far" };
}

/**
 * 号車の順位。座る／バランスとも「町田で座れる見込み」を着座側の指標にする（v4）。
 * 新横浜は順位には使わず、表示上の参考値。
 */
export function recommend(trainId, mode) {
  const cars = allCars(trainId);
  const score = (c) => {
    const seat = c.atMachida.p;
    const xfer = 1 - Math.abs(c.car - TRANSFER_CAR_YOKOHAMA) / 7;
    if (mode === "seat") return seat;
    if (mode === "transfer") return xfer;
    return seat * 0.7 + xfer * 0.3;
  };
  const ranked = [...cars].sort((a, b) => {
    const d = score(b) - score(a);
    if (Math.abs(d) > 1e-12) return d;
    if (a.usual !== b.usual) return a.usual ? -1 : 1;
    const dS = b.atShinYokohama.p - a.atShinYokohama.p;
    if (Math.abs(dS) > 1e-12) return dS;
    return a.car - b.car;
  });
  return { best: ranked[0], ranked, cars, score };
}

export function pct(p) {
  return `${Math.round(p * 100)}%`;
}

export function positionCode(car, door, side, seat) {
  const c = Number(car);
  const d = Number(door);
  const s = String(side || "").toLowerCase() === "r" ? "r" : "l";
  const n = Number(seat);
  if (!c || !d || !n) return "";
  return `${c}-${d}-${s}-${n}`;
}

export const LOG_STATIONS = STOP_NAMES.filter((n) => n !== "相模原");
