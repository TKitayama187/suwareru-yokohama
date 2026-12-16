import {
  TRAINS,
  TRAIN_ORDER,
  USUAL_CAR,
  TRANSFER_CAR_YOKOHAMA,
  TRANSFER_CAR_KEIHIN,
  KEIHIN,
  STOP_NAMES,
  allCars,
  recommend,
  pct,
  initModel,
  getTrain,
  isKnownTrainId,
  trainTimeFactor,
  positionCode
} from "./model.js?v=10";
import {
  loadRides,
  startRide,
  addEvent,
  updateEvent,
  deleteEvent,
  closeRide,
  deleteRide,
  clearAllLogs,
  getActiveRide,
  loadDraft,
  saveDraft,
  clearDraft,
  loadBoardDraft,
  saveBoardDraft,
  clearBoardDraft,
  suggestStation,
  tokyoMinutes,
  formatEventLine,
  formatRideSummary,
  shareText,
  exportPayload,
  importPayload,
  seatsLabel,
  updateRideMeta,
  parseSeatNumbers,
  reopenRide,
  autoCloseStaleRides
} from "./log.js?v=10";

await initModel();

const PREF_KEY = "suwareru-yokohama-prefs-v1";

const $ = (sel, root = document) => root.querySelector(sel);

function loadPrefs() {
  try {
    return JSON.parse(localStorage.getItem(PREF_KEY) || "{}");
  } catch {
    return {};
  }
}

function savePrefs(p) {
  localStorage.setItem(PREF_KEY, JSON.stringify(p));
}

function todayTokyo() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Tokyo" });
}

function stateFromUrl() {
  const q = new URLSearchParams(location.search);
  const prefs = loadPrefs();
  const rawTrain = q.get("train") || prefs.trainId || "814";
  const trainId = isKnownTrainId(rawTrain) ? rawTrain : "814";
  return {
    trainId,
    mode: ["seat", "balance", "transfer"].includes(q.get("mode"))
      ? q.get("mode")
      : prefs.mode || "seat",
    focusCar: q.get("car") ? Number(q.get("car")) : null,
    shot: q.get("shot") || null
  };
}

let state = stateFromUrl();

const logState = {
  car: 7,
  door: 2,
  side: "l",
  seat: 5
};

const composer = {
  station: "町田",
  seats: [],
  note: "",
  editEventId: null,
  sitPick: false
};

function current() {
  const rec = recommend(state.trainId, state.mode);
  const usual = rec.cars.find((c) => c.car === USUAL_CAR);
  const focus = rec.cars.find((c) => c.car === (state.focusCar || rec.best.car)) || rec.best;
  return { train: getTrain(state.trainId), rec, usual, focus };
}

function render() {
  savePrefs({ trainId: state.trainId, mode: state.mode });
  const { train, rec, usual, focus } = current();
  $("#train-pills").innerHTML = TRAIN_ORDER.map((id) => {
    const t = TRAINS[id];
    return `
      <button type="button" class="pill ${t.id === state.trainId ? "is-on" : ""}" data-train="${t.id}">
        <span class="pill-time">${t.label}</span>
        <span class="pill-sub">${t.type} ${t.dest}行き</span>
      </button>`;
  }).join("");

  $("#mode-pills").querySelectorAll("[data-mode]").forEach((btn) => {
    btn.classList.toggle("is-on", btn.dataset.mode === state.mode);
  });

  if (String(state.trainId).startsWith("t")) {
    const dep = getTrain(state.trainId).depSagamihara;
    const hhmm = dep.replace(/^(\d):/, "0$1:");
    const padded = dep.length === 4 ? `0${dep}` : dep;
    $("#other-dep").value = padded.padStart(5, "0");
  }

  const modeLabel = { seat: "座りやすさ優先（町田）", balance: "バランス", transfer: "乗り換え優先" }[state.mode];
  const best = rec.best;
  const same = best.car === USUAL_CAR;

  const factor = trainTimeFactor(state.trainId);
  const estNote = train.official
    ? ""
    : `<p class="route-line warn">停車時刻は目安です。行き先と正確な時刻は公式時刻表で確認してください。</p>`;
  const earlyNote =
    factor < 0.95
      ? `<p class="route-line">早い便のため、町田の見込みはピークより低め（係数 ${factor.toFixed(2)}）。</p>`
      : "";

  $("#route-meta").innerHTML = `
    <p class="route-line">相模原 <strong>${train.depSagamihara}</strong>発 → 東神奈川 <strong>${train.arrHigashiKanagawa}</strong>着<span class="muted">（${train.arrNote}）</span></p>
    <p class="route-line">${train.trainNo ? train.trainNo + " " : ""}${train.type} <strong>${train.dest}</strong>行き · ${train.destNote}</p>
    ${estNote}${earlyNote}
  `;

  $("#reco-card").innerHTML = renderReco(modeLabel, best, usual, same, rec.cars, factor);
  $("#cars").innerHTML = rec.cars
    .map((c) => renderCarRow(c, best.car, focus.car))
    .join("");
  $("#journey").innerHTML = renderJourney(focus, usual, best, factor);
  $("#keihin").innerHTML = renderKeihin(train, best, usual);
  renderLogUI();

  if (state.shot) {
    document.body.dataset.shot = state.shot;
    const map = {
      keihin: "#keihin-section",
      about: "#about",
      report: "#report-section",
      journey: "#journey-section",
      cars: "#cars-section"
    };
    const el = map[state.shot] && $(map[state.shot]);
    if (el) el.scrollIntoView();
  }
}

function renderReco(modeLabel, best, usual, same, cars, factor) {
  const usualMark = usual.atMachida.mark;
  const bestMark = best.atMachida.mark;
  return `
    <div class="reco-head">
      <p class="eyebrow">いまの視点 · ${modeLabel}</p>
      <h2>${same ? `いつもの${USUAL_CAR}号車がおすすめ` : `おすすめは${best.car}号車`}</h2>
    </div>
    <div class="tradeoff">
      <article class="trade-col ${same ? "is-best is-usual" : "is-usual"}">
        <p class="trade-kicker">いつもの号車</p>
        <p class="trade-car">${USUAL_CAR}<span>号車</span></p>
        <p class="trade-why">後ろから2両目 · 東神奈川の乗換専用階段</p>
        <p class="trade-machida"><strong>${pct(usual.atMachida.p)}</strong><span class="trade-mark">${usualMark}</span></p>
        <p class="trade-machida-cap">町田で座れる見込み${factor === 1 ? badge("ユーザー校正") : badge("早い便の目安")}</p>
        <p class="trade-nagatsuta">長津田まで ${pct(usual.atNagatsuta.p)}（${usual.atNagatsuta.mark}）· ${nagatsutaBasis(usual.car)}</p>
        <p class="trade-bonus">新横浜のあと ${pct(usual.atShinYokohama.p)}（${usual.atShinYokohama.mark}）· 参考</p>
        <p class="trade-walk">${usual.transferWalk.label}</p>
      </article>
      <article class="trade-col ${same ? "is-same" : "is-best"}">
        <p class="trade-kicker">${same ? "この視点でも同じ" : "この視点のおすすめ"}</p>
        <p class="trade-car">${best.car}<span>号車</span></p>
        <p class="trade-why">${same ? "乗換最短と、町田での空きが両立しやすい" : tradeWhy(best)}</p>
        <p class="trade-machida"><strong>${pct(best.atMachida.p)}</strong><span class="trade-mark">${bestMark}</span></p>
        <p class="trade-machida-cap">町田で座れる見込み</p>
        <p class="trade-nagatsuta">長津田まで ${pct(best.atNagatsuta.p)}（${best.atNagatsuta.mark}）· ${nagatsutaBasis(best.car)}</p>
        <p class="trade-bonus">新横浜のあと ${pct(best.atShinYokohama.p)}（${best.atShinYokohama.mark}）· 参考</p>
        <p class="trade-walk">${best.transferWalk.label}</p>
      </article>
    </div>
    <p class="trade-note">${same ? sameNote(usual, cars, factor) : tradeNote(best, usual)}</p>
  `;
}

/** v10: 「長津田までに座れる見込み」の根拠。3号車だけ記録4回に基づく。 */
function nagatsutaBasis(car) {
  return car === 3 ? "記録4回中4回" : "推定";
}

function badge(text) {
  return `<span class="cal-badge">${text}</span>`;
}

function sameNote(usual, cars, factor) {
  const alt = cars.filter((c) => c.car !== usual.car).sort((a, b) => b.atMachida.p - a.atMachida.p)[0];
  const early =
    factor < 0.95
      ? `早い便は町田で降りる人が少ない目安（時刻係数 ${factor.toFixed(2)}）なので、ピークの約50%より低めに出しています。`
      : `ピーク帯では、町田での体感校正（約50%）を使っています。`;
  return `座ることを優先すると、いつもの7号車が町田で一番見込みが高い、という結果です。${early}階段に近い4・5号車は降りる人も多い一方で、乗ってくる立ち客も多く席の取り合いになりやすいため、11/17の実測（4号車は町田・新横浜とも空席0）を受けて大きく下げています。7号車以外なら、町田 ${pct(alt.atMachida.p)} の${alt.car}号車が次点です（新横浜のあと ${pct(alt.atShinYokohama.p)} は参考）。いずれも推定で、着席は保証しません。`;
}

function tradeWhy(best) {
  if (best.car === 8) return "最後尾。乗るとき少し空いていやすく、乗換階段まで1両";
  if (best.car === 5 || best.car === 4) return "階段に近く降車は多いが、立ち客も多い号車（11/17実測で下方修正）";
  if (best.car === 6) return "乗換階段の隣。長津田のESにも近い";
  if (best.car === 3) return "町田での見込みが、いつもの号車に次いで高い側";
  return "この視点での総合";
}

function tradeNote(best, usual) {
  const dM = Math.round((best.atMachida.p - usual.atMachida.p) * 100);
  const dS = Math.round((best.atShinYokohama.p - usual.atShinYokohama.p) * 100);
  const walk = best.transferWalk.minutes - usual.transferWalk.minutes;
  const sit =
    dM === 0
      ? "町田の見込みはいつもの号車と同程度です。"
      : `町田で${dM >= 0 ? "+" : ""}${dM}ポイントの差（推定）です。`;
  const bonus = `新横浜のあとの差は${dS >= 0 ? "+" : ""}${dS}ポイント（参考）。`;
  const x =
    walk === 0
      ? "乗換の歩数はほぼ同じです。"
      : walk > 0
        ? `乗換はいつもの号車より約${walk}分長く歩く見込みです。`
        : "乗換はいつもの号車より短く済みます。";
  return `いつもの${USUAL_CAR}号車と比べて、${sit}${bonus}${x} いずれも推定で、着席は保証しません。`;
}

function renderCarRow(c, bestCar, focusCar) {
  const cls = [
    "car",
    c.usual ? "is-usual" : "",
    c.car === bestCar ? "is-best" : "",
    c.car === focusCar ? "is-focus" : ""
  ]
    .filter(Boolean)
    .join(" ");
  return `
    <button type="button" class="${cls}" data-car="${c.car}" aria-pressed="${c.car === focusCar}">
      <span class="car-dir">${c.car === 1 ? "先頭 · 東神奈川" : c.car === 8 ? "最後尾 · 八王子" : ""}</span>
      <span class="car-no">${c.car}</span>
      <span class="car-marks">
        <span class="m" title="町田">${c.atMachida.mark}</span>
        <span class="arrow">→</span>
        <span class="m muted-mark" title="新横浜（参考）">${c.atShinYokohama.mark}</span>
      </span>
      <span class="car-p">${pct(c.atMachida.p)}<small>町田</small><span class="car-nagatsuta">長津田まで ${pct(c.atNagatsuta.p)}<small>${nagatsutaBasis(c.car)}</small></span><span class="car-bonus">${pct(c.atShinYokohama.p)} 新横浜（参考）</span></span>
      <span class="car-tags">
        ${c.usual ? '<span class="tag tag-usual">いつもの</span>' : ""}
        ${c.car === bestCar ? '<span class="tag tag-best">おすすめ</span>' : ""}
        ${c.car === 5 ? '<span class="tag">弱冷房</span>' : ""}
      </span>
    </button>
  `;
}

function flowLabel(s) {
  const t = Math.round((s.transferShare || 0) * 100);
  const e = Math.round((s.exitShare || 1) * 100);
  if (t === 0) return `<span class="flow-pill is-exit">朝は出口中心（推定）</span>`;
  return `<span class="flow-pill is-xfer">乗換 約${t}%</span><span class="flow-pill is-exit">出口 約${e}%</span>`;
}

function miniBars(values, focusCar, kind) {
  const list = values && values.length ? values : [0, 0, 0, 0, 0, 0, 0, 0];
  const max = Math.max(...list, 0.0001);
  const base = kind === "crowd" ? "abar cbar" : "abar";
  const label = kind === "crowd" ? "号車ごとの立ち客の多さ" : "号車ごとの降車の集まりやすさ";
  return `<div class="alight-row" aria-label="${label}">
    ${list
      .map((v, i) => {
        const car = i + 1;
        const h = Math.max(4, Math.round((v / max) * 22));
        const hot = kind === "crowd" ? v >= 1.12 : v >= max * 0.85;
        const cls = [base, car === focusCar ? "is-me" : "", hot ? "is-hot" : ""]
          .filter(Boolean)
          .join(" ");
        return `<span class="${cls}" style="height:${h}px" title="${car}号車"></span>`;
      })
      .join("")}
  </div>`;
}

function stationBars(s, focusCar) {
  return `<div class="bar-block">
    <p class="bar-label">降車の集まりやすさ（推定）</p>
    ${miniBars(s.shares, focusCar, "alight")}
    <p class="bar-label">立ち客の多さ（推定）</p>
    ${miniBars(s.crowd, focusCar, "crowd")}
    <p class="bar-note">1 → 8　上は降りる人、下は立ち客。両方高い号車（3〜5号車など）は、空いた席の取り合いになりやすい。</p>
  </div>`;
}

function extraHint(s, focus, factor) {
  if (s.name === "町田") {
    const why35 = `<p class="j-hint">下の棒は立ち客の多さです。3〜5号車は階段に近く降りる人は多い一方、立ち客も多く席の取り合いになりやすい、という見立てです（11/17・12/2の4号車）。</p>`;
    if (focus.car === USUAL_CAR) {
      if (factor < 0.95) {
        return `${why35}<p class="j-hint">ピーク便ではだいたい2回に1回、として校正しています。この便は早い時間の目安として、降りる人を少なめに見ています（11/19の観測）。</p>`;
      }
      return `${why35}<p class="j-hint">ここで座るのがだいたい2回に1回、としていつもの号車を校正しています。7号車は中央改札の階段側です。</p>`;
    }
    return why35;
  }
  if (s.name === "長津田" && focus.car === 3 && factor >= 0.95) {
    return `<p class="j-hint">3号車は4回乗って、長津田までに4回とも座れています（12/3は町田、12/9・12/10・12/14は長津田）。町田では4回中1回でした。</p>`;
  }
  if (s.name === "新横浜") {
    return `<p class="j-hint">参考値です。列車全体では降車が多い、という体感と整合します。階段は2・4・5号車寄りのため、7号車の上積みは限定的（推定）です。</p>`;
  }
  if (s.name === "東神奈川") {
    return `<p class="j-hint">乗換専用階段は${TRANSFER_CAR_YOKOHAMA}号車。京浜東北・北行は4番線、階段を出るとおよそ${TRANSFER_CAR_KEIHIN}号車付近。</p>`;
  }
  if (s.name === "中山") {
    return `<p class="j-hint">グリーンライン乗換は1号車側、出口は5・7号車側、と分かれます。</p>`;
  }
  return "";
}

function renderJourney(focus, usual, best, factor) {
  const showUsual = focus.car !== USUAL_CAR;
  const rows = focus.journey
    .map((s) => {
      const u = usual.journey.find((x) => x.name === s.name);
      const isMachida = s.name === "町田";
      const cal =
        s.source === "user"
          ? badge("ユーザー校正")
          : s.source === "user-direction"
            ? badge("体感の方向・号車位置は推定")
            : s.source === "car3-obs"
              ? badge("3号車の記録4回中1回")
              : s.source === "car3-obs-n"
                ? badge("3号車の記録4回中4回")
                : "";
      const key = isMachida || s.transferShare > 0 || s.name === "淵野辺" || s.name === "鴨居";
      return `
        <li class="${key ? "is-key" : ""} ${isMachida ? "is-primary" : ""}">
          <div class="j-time">${s.time || "—"}</div>
          <div class="j-body">
            <p class="j-name">${s.name}<span class="j-role">${s.role || ""}${isMachida ? " · 主指標" : s.name === "新横浜" ? " · 参考" : ""}</span></p>
            <p class="j-p${isMachida ? " is-primary-p" : ""}">
              ${focus.car}号車 ${s.mark} ${pct(s.p)}
              ${cal}
              ${showUsual ? `<span class="j-cmp">いつもの${USUAL_CAR}号車 ${u.mark} ${pct(u.p)}</span>` : ""}
            </p>
            <p class="j-why">${s.why}</p>
            <div class="j-flow">${flowLabel(s)}</div>
            ${stationBars(s, focus.car)}
            ${s.isFocusCarHot ? `<p class="j-hot">${focus.car}号車はこの駅の降車が集まりやすい側です。</p>` : ""}
            ${s.isFocusCarCrowded ? `<p class="j-hot">${focus.car}号車は、この駅までの立ち客が多めです。</p>` : ""}
            ${extraHint(s, focus, factor)}
          </div>
        </li>`;
    })
    .join("");
  return `
    <header class="section-h">
      <h3>${focus.car}号車の見通し</h3>
      <p>数字は「その駅を出発する時点で、すでに座れている見込み」です。主に見たいのは町田です。棒グラフは、降りる人の集まりやすさと、立ち客の多さ（推定）です。</p>
    </header>
    <ol class="timeline">${rows}</ol>
  `;
}

function renderKeihin(train, best, usual) {
  const options = (train.keihinOptions || [])
    .map(
      (o) => `<li><strong>${o.time}</strong> ${o.dest}行き<span class="muted"> · ${o.note}</span></li>`
    )
    .join("");
  const clock = options
    ? `<h4 class="subh">乗り継ぎの目安（北行・公式駅時刻表）</h4><ul class="clock">${options}</ul>`
    : `<h4 class="subh">乗り継ぎの目安</h4><p class="fine">この発車時刻の乗り継ぎは公式時刻表で確認してください。</p>`;
  const hints = KEIHIN.boardHint
    .map(
      (h) => `<article class="hint-card"><h4>${h.title}（${h.cars.map((n) => n + "号車").join("・")}）</h4><p>${h.text}</p></article>`
    )
    .join("");
  return `
    <p class="lead">東神奈川からは <strong>京浜東北線 北行</strong>（川崎・東京・大宮方面）です。川崎は東神奈川の北にあり、大船方面の南行とは逆方向です。</p>
    <p>横浜線は${usual.car}号車（いつもの）だと乗換専用階段の目の前。おすすめの${best.car}号車は${best.transferWalk.label}。</p>
    ${clock}
    <p class="fine">出典: JR東日本 東神奈川駅 京浜東北線 蒲田・品川方面 平日。<a href="https://timetables.jreast.co.jp/2612/timetable/tt1276/1276030.html" target="_blank" rel="noopener">公式時刻表で確認</a></p>
    <div class="keihin-cars" aria-label="京浜東北線10両">
      ${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
        .map((n) => {
          const role =
            n === 9 ? "乗換階段" : n === 3 ? "女性専用（朝）" : n === 1 ? "先頭の反対側" : n === 10 ? "進行方向" : "";
          return `<span class="kcar ${n === 9 ? "is-xfer" : ""} ${n === 3 ? "is-women" : ""}">${n}${role ? `<small>${role}</small>` : ""}</span>`;
        })
        .join("")}
    </div>
    <div class="hint-grid">${hints}</div>
    <p class="fine">川崎駅（北行4番線）: 中央南改札・京急方面は2〜5号車、北改札・アトレ方面は7〜9号車が近い目安（わだっつ）。${KEIHIN.womenOnly}。東神奈川→川崎は3駅と短く、朝の北行はもともと混んでいるため、座れる見込みは横浜線より低めの推定です。</p>
  `;
}


function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function showToast(text, { actionLabel = "", onAction = null, ms = 2600 } = {}) {
  const toast = $("#toast");
  toast.hidden = false;
  toast.textContent = "";
  const span = document.createElement("span");
  span.textContent = text;
  toast.appendChild(span);
  if (actionLabel && onAction) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "toast-action";
    btn.textContent = actionLabel;
    btn.addEventListener("click", () => {
      clearTimeout(showToast._t);
      toast.hidden = true;
      onAction();
    });
    toast.appendChild(btn);
  }
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => {
    toast.hidden = true;
  }, ms);
}

function doorLabel(d) {
  return { 1: "1–2番", 2: "2–3番", 3: "3–4番" }[d] || `${d}`;
}

/** 日付を手で直したか。直していなければ、乗車を記録する瞬間の東京の今日を使う。 */
let boardDateEdited = false;
let boardTrainDay = "";

function refreshBoardDate() {
  const dateEl = $("#log-date");
  if (dateEl && !boardDateEdited) dateEl.value = todayTokyo();
}

function persistBoardDraft() {
  const dateEl = $("#log-date");
  const trainEl = $("#log-train");
  if (!dateEl || !trainEl) return;
  saveBoardDraft({
    // 手で直した日付だけ下書きに残す（自動の「今日」は保存しない）
    date: boardDateEdited ? dateEl.value : "",
    dateEdited: boardDateEdited,
    // 列車は、今日手で選んだときだけ下書きに残す（昨日までの選択を持ち越さない）
    trainId: boardTrainDay === todayTokyo() ? trainEl.value : "",
    trainDay: boardTrainDay,
    car: logState.car,
    door: logState.door,
    side: logState.side,
    seat: logState.seat
  });
}

function persistComposerDraft() {
  const active = getActiveRide();
  if (!active) return;
  const noteEl = $("#log-note");
  if (noteEl) composer.note = noteEl.value;
  saveDraft({
    rideId: active.id,
    station: composer.station,
    seats: composer.seats,
    note: composer.note,
    editEventId: composer.editEventId
  });
}

function currentStops(trainId) {
  return getTrain(trainId || state.trainId).stops || STOP_NAMES.map((n) => [n, ""]);
}

function restoreComposerFromDraft(ride) {
  const draft = loadDraft();
  if (draft && ride && draft.rideId === ride.id) {
    composer.station = draft.station || suggestNext(ride);
    composer.seats = Array.isArray(draft.seats) ? draft.seats.map(Number).filter((n) => n >= 1 && n <= 7) : [];
    composer.note = draft.note || "";
    composer.editEventId = draft.editEventId || null;
    // v9: ここで sitPick を消すと、複数席を選んで「ここに座った」を押しても
    // 直後の再描画で「どの席に座りましたか？」が出なかった（押せないように見えた原因）
    return;
  }
  if (!composer.station || !ride) composer.station = ride ? suggestNext(ride) : "町田";
  if (ride && !STOP_NAMES.includes(composer.station)) composer.station = suggestNext(ride);
}

function suggestNext(ride) {
  return suggestStation(ride, currentStops(ride?.trainId), tokyoMinutes());
}

function updateLogCode() {
  const code = positionCode(logState.car, logState.door, logState.side, logState.seat);
  const el = $("#log-code");
  if (el) el.textContent = code || "—";
  const setOn = (root, val) => {
    if (!root) return;
    root.querySelectorAll(".choice").forEach((b) => {
      b.classList.toggle("is-on", String(b.dataset.value) === String(val));
    });
  };
  setOn($("#log-car"), logState.car);
  setOn($("#log-door"), logState.door);
  setOn($("#log-side"), logState.side);
  setOn($("#log-seat"), logState.seat);
  persistBoardDraft();
}

function initBoardForm() {
  const draft = loadBoardDraft() || {};
  if (draft.car) logState.car = Number(draft.car);
  if (draft.door) logState.door = Number(draft.door);
  if (draft.side) logState.side = draft.side;
  if (draft.seat) logState.seat = Number(draft.seat);
  const dateEl = $("#log-date");
  boardDateEdited = Boolean(draft.dateEdited && draft.date);
  boardTrainDay = draft.trainDay === todayTokyo() && draft.trainId ? draft.trainDay : "";
  dateEl.value = boardDateEdited ? draft.date : todayTokyo();
  const cars = [1, 2, 3, 4, 5, 6, 7, 8]
    .map((n) => `<button type="button" class="choice" data-value="${n}">${n}</button>`)
    .join("");
  $("#log-car").innerHTML = cars;
  $("#log-door").innerHTML = [1, 2, 3]
    .map((n) => `<button type="button" class="choice" data-value="${n}">${n}<small>${doorLabel(n)}</small></button>`)
    .join("");
  $("#log-side").innerHTML = `
    <button type="button" class="choice" data-value="l">左（l）</button>
    <button type="button" class="choice" data-value="r">右（r）</button>`;
  $("#log-seat").innerHTML = [1, 2, 3, 4, 5, 6, 7]
    .map((n) => `<button type="button" class="choice" data-value="${n}">${n}</button>`)
    .join("");
  syncLogTrainOptions(true, boardTrainDay ? draft.trainId : undefined);
  updateLogCode();
}

function syncLogTrainOptions(forceDefault, draftTrainId) {
  const sel = $("#log-train");
  if (!sel) return;
  const prev = draftTrainId || sel.value;
  const curId = state.trainId;
  const opts = TRAIN_ORDER.map((id) => {
    const t = TRAINS[id];
    return `<option value="${t.id}">${t.label} ${t.dest}行き</option>`;
  });
  if (String(curId).startsWith("t")) {
    const t = getTrain(curId);
    opts.push(`<option value="${t.id}">${t.label}（目安）</option>`);
  }
  sel.innerHTML = opts.join("");
  const valid = [...sel.options].some((o) => o.value === prev);
  if (forceDefault && draftTrainId && valid) sel.value = draftTrainId;
  else if (forceDefault || !prev) sel.value = TRAINS[curId] || String(curId).startsWith("t") ? curId : "814";
  else if (valid) sel.value = prev;
  else sel.value = TRAINS[curId] ? curId : "814";
}

/** v9: 着席する席を1つ選ぶボタン。複数席を選んでいたらその席だけ、0席なら1〜7。 */
function renderSitPick() {
  const root = $("#sit-pick-seats");
  if (!root) return;
  const choices = composer.seats.length >= 2 ? [...composer.seats] : [1, 2, 3, 4, 5, 6, 7];
  root.innerHTML = choices
    .map((n) => `<button type="button" class="choice" data-sit="${n}">${n}</button>`)
    .join("");
}

function renderSeatButtons(root, selected, { multi, prefix }) {
  if (!root) return;
  const sel = new Set((selected || []).map(Number));
  root.innerHTML = [1, 2, 3, 4, 5, 6, 7]
    .map((n) => `<button type="button" class="choice ${sel.has(n) ? "is-on" : ""}" data-${prefix}="${n}" aria-pressed="${sel.has(n)}">${n}</button>`)
    .join("");
  root.dataset.multi = multi ? "1" : "0";
}

function renderComposer(ride) {
  const box = $("#event-composer");
  if (!ride) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  box.classList.toggle("is-editing", Boolean(composer.editEventId));
  const editBar = $("#edit-bar");
  editBar.hidden = !composer.editEventId;
  $("#edit-bar-text").textContent = composer.editEventId ? "この出来事を修正" : "この出来事を修正";

  const suggested = suggestNext(ride);
  if (!composer.station) composer.station = suggested;
  $("#log-stations").innerHTML = STOP_NAMES.map((st) => {
    const on = st === composer.station ? "is-on" : "";
    const next = st === suggested && st !== composer.station ? "is-next" : st === suggested ? "is-next" : "";
    return `<button type="button" class="chip ${on} ${next}" data-station="${st}">${st}</button>`;
  }).join("");

  const editing = composer.editEventId && ride.events.find((e) => e.id === composer.editEventId);
  const seatedEdit = editing && editing.type === "seated";
  $("#seat-row-label").textContent = seatedEdit ? "座った座席（1つ）" : "空いた座席（複数可）";
  const selected = seatedEdit && editing.seat ? [editing.seat] : composer.seats;
  renderSeatButtons($("#log-seats"), selected, { multi: !seatedEdit, prefix: "seat" });

  const noteEl = $("#log-note");
  if (document.activeElement !== noteEl) noteEl.value = composer.note || "";

  $("#sit-pick").hidden = !composer.sitPick;
  if (composer.sitPick) {
    renderSitPick();
  }

  const freedBtn = $("#btn-freed");
  const sitBtn = $("#btn-seated");
  if (composer.editEventId) {
    freedBtn.textContent = "空いたとして保存";
    sitBtn.textContent = "着席として保存";
  } else {
    freedBtn.textContent = "空いた（座れず）";
    sitBtn.textContent = "ここに座った";
  }
}

function renderActiveBanner(ride) {
  const box = $("#active-ride");
  const board = $("#board-form");
  if (!ride) {
    box.hidden = true;
    box.innerHTML = "";
    board.hidden = false;
    return;
  }
  box.hidden = false;
  board.hidden = true;
  const pos = ride.position?.code || "立ち位置なし";
  box.innerHTML = `
    <div class="ride-banner">
      <p class="ride-status">記録中</p>
      <p class="ride-title">${escapeHtml(ride.date || "")} ${escapeHtml(ride.trainLabel || ride.trainId || "")} · <span class="pos-code">${escapeHtml(pos)}</span></p>
      <p class="ride-sub">席が空いた駅と、座った駅をその場で残してください。タップですぐ保存されます。</p>
      <button type="button" class="btn-lite" id="btn-show-board">別の乗車を始める</button>
    </div>`;
}

function renderTimeline(ride) {
  const box = $("#ride-timeline");
  if (!ride) {
    box.innerHTML = "";
    return;
  }
  const events = ride.events || [];
  if (!events.length) {
    box.innerHTML = `<p class="muted">まだ出来事はありません。</p>`;
    return;
  }
  box.innerHTML = `<ol class="event-list">${events
    .map((ev) => {
      const note = ev.note ? `<div class="ev-note">${escapeHtml(ev.note)}</div>` : "";
      const canEdit = ev.type === "freed" || ev.type === "seated" || ev.type === "board";
      return `<li data-event-id="${escapeHtml(ev.id)}">
        <div>
          <div class="ev-line">${escapeHtml(formatEventLine(ev))}</div>
          ${note}
        </div>
        <div class="ev-actions">
          ${canEdit ? `<button type="button" class="btn-lite" data-edit-ev="${escapeHtml(ev.id)}">修正</button>` : ""}
          <button type="button" class="btn-lite btn-del" data-del-ev="${escapeHtml(ev.id)}">削除</button>
        </div>
      </li>`;
    })
    .join("")}</ol>`;
}


/* ===== v7: これまでの記録（終了した乗車）の修正 ===== */
const pastEdit = {
  rideId: null, // 編集モード中の乗車
  eventId: null, // 出来事を修正中ならその id
  header: false, // 乗車そのもの（日付・電車・立ち位置）を修正中
  station: "",
  seats: [],
  pos: { car: 7, door: 2, side: "l", seat: 5 }
};

function pastPosButtons(prefix, values, current, labelFn) {
  return values
    .map((v) => `<button type="button" class="choice ${String(v) === String(current) ? "is-on" : ""}" data-${prefix}="${v}" aria-pressed="${String(v) === String(current)}">${labelFn ? labelFn(v) : v}</button>`)
    .join("");
}

function pastStationChips(ride, selected) {
  const names = currentStops(ride?.trainId).map(([n]) => n);
  const list = names.length ? names : STOP_NAMES;
  return list
    .map((st) => `<button type="button" class="chip ${st === selected ? "is-on" : ""}" data-pe-station="${escapeHtml(st)}">${escapeHtml(st)}</button>`)
    .join("");
}

function pastSeatRow(selected, multi, prefix) {
  const sel = new Set((selected || []).map(Number));
  return [1, 2, 3, 4, 5, 6, 7]
    .map((n) => `<button type="button" class="choice ${sel.has(n) ? "is-on" : ""}" data-${prefix}="${n}" aria-pressed="${sel.has(n)}">${n}</button>`)
    .join("");
}

function renderPastEventEditor(ride, ev) {
  const isSeated = ev.type === "seated";
  return `<div class="past-editor">
    <p class="log-label">出来事を修正</p>
    <p class="log-sub">駅</p>
    <div class="chip-list stations">${pastStationChips(ride, pastEdit.station)}</div>
    <p class="log-sub">${isSeated ? "座った座席（1つ）" : "空いた座席（複数可）"}</p>
    <div class="seat-row">${pastSeatRow(pastEdit.seats, !isSeated, "pe-seat")}</div>
    <div class="past-editor-actions">
      <button type="button" class="btn btn-yes" data-pe-save>この内容で保存</button>
      <button type="button" class="btn btn-sub" data-pe-cancel>やめる</button>
    </div>
  </div>`;
}

function pastTrainOptions(ride) {
  const ids = [...TRAIN_ORDER];
  if (ride.trainId && !ids.includes(ride.trainId) && isKnownTrainId(ride.trainId)) ids.push(ride.trainId);
  return ids
    .map((id) => {
      const t = getTrain(id);
      return `<option value="${escapeHtml(id)}" ${id === ride.trainId ? "selected" : ""}>${escapeHtml(t.label)} ${escapeHtml(t.dest || "")}行き</option>`;
    })
    .join("");
}

function renderPastHeaderEditor(ride) {
  const p = pastEdit.pos;
  const code = positionCode(p.car, p.door, p.side, p.seat) || "—";
  return `<div class="past-editor">
    <p class="log-label">乗車の日付・電車・立ち位置を修正</p>
    <div class="log-grid">
      <label>日付 <input type="date" data-pe-date value="${escapeHtml(ride.date || "")}"></label>
      <label>電車 <select data-pe-train>${pastTrainOptions(ride)}</select></label>
    </div>
    <p class="log-sub">立ち位置 <span class="pos-code">${escapeHtml(code)}</span></p>
    <p class="log-sub">号車</p>
    <div class="choice-row">${pastPosButtons("pe-car", [1, 2, 3, 4, 5, 6, 7, 8], p.car)}</div>
    <p class="log-sub">ドア（あいだ）</p>
    <div class="choice-row">${pastPosButtons("pe-door", [1, 2, 3], p.door, (d) => `${d}<small>${doorLabel(d)}</small>`)}</div>
    <p class="log-sub">左右（進行方向を向いて）</p>
    <div class="choice-row">${pastPosButtons("pe-side", ["l", "r"], p.side, (x) => (x === "r" ? "右（r）" : "左（l）"))}</div>
    <p class="log-sub">目の前の座席（前から）</p>
    <div class="choice-row seat-row">${pastPosButtons("pe-pos-seat", [1, 2, 3, 4, 5, 6, 7], p.seat)}</div>
    <div class="past-editor-actions">
      <button type="button" class="btn btn-yes" data-pe-header-save>この内容で保存</button>
      <button type="button" class="btn btn-sub" data-pe-header-cancel>やめる</button>
    </div>
  </div>`;
}

function renderPastRideEdit(ride) {
  const events = ride.events || [];
  const newEv = String(pastEdit.eventId || "").startsWith("new:")
    ? { id: pastEdit.eventId, type: pastEdit.eventId.slice(4), station: pastEdit.station, isNew: true }
    : null;
  const lines = events
    .concat(newEv ? [newEv] : [])
    .map((ev) => {
      const editable = ev.type === "freed" || ev.type === "seated";
      const note = ev.note ? `<div class="ev-note">${escapeHtml(ev.note)}</div>` : "";
      if (pastEdit.eventId === ev.id && editable) {
        return `<li class="is-editing"><div class="ev-line">${ev.isNew ? "新しい出来事" : escapeHtml(formatEventLine(ev))}</div>${renderPastEventEditor(ride, ev)}</li>`;
      }
      return `<li>
        <div class="ev-line">${escapeHtml(formatEventLine(ev))}</div>
        ${note}
        <div class="ev-actions">
          ${editable ? `<button type="button" class="btn-lite" data-pe-edit="${escapeHtml(ev.id)}">修正</button>` : ""}
          <button type="button" class="btn-lite btn-del" data-pe-del="${escapeHtml(ev.id)}">削除</button>
        </div>
      </li>`;
    })
    .join("");
  return `<div class="past-edit">
    <div class="past-edit-bar">
      <span>編集中：直したらすぐ保存されます</span>
      <button type="button" class="btn-lite" data-pe-done>編集を終える</button>
    </div>
    ${pastEdit.header ? renderPastHeaderEditor(ride) : `<button type="button" class="btn btn-sub btn-block" data-pe-header>日付・電車・立ち位置を修正</button>`}
    <ol class="event-list past-edit-events">${lines || "<li class=\"muted\">出来事はありません。</li>"}</ol>
    <div class="past-add">
      <button type="button" class="btn btn-sub" data-pe-add="freed">＋ 空いた席を追加</button>
      <button type="button" class="btn btn-sub" data-pe-add="seated">＋ 着席を追加</button>
    </div>
  </div>`;
}
/* ===== /v7 ===== */

function renderPastRides() {
  const box = $("#rides-view");
  const active = getActiveRide();
  const list = loadRides()
    .filter((r) => !active || r.id !== active.id)
    .slice()
    .sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.ts || "").localeCompare(String(a.ts || "")));
  if (!list.length) {
    box.innerHTML = active
      ? ""
      : `<p class="muted">まだ記録はありません。結果はこの端末の中だけに保存します。</p>`;
    return;
  }
  box.innerHTML = `<p class="log-label">これまでの記録</p><ul class="rides-list">${list
    .map((r) => {
      const pos = r.position?.code || "立ち位置なし";
      const seated =
        r.seated === true
          ? `座れた${r.seatedAt ? "（" + r.seatedAt + (r.seatedSeat ? " " + r.seatedSeat + "番" : "") + "）" : ""}`
          : "座れなかった";
      const evs = (r.events || [])
        .filter((e) => e.type === "freed" || e.type === "seated")
        .map((e) => `<li>${escapeHtml(formatEventLine(e))}</li>`)
        .join("");
      const inEdit = pastEdit.rideId === r.id;
      return `<li class="${inEdit ? "is-editing" : ""}">
        <div class="ride-head">
          <div>
            <strong>${escapeHtml(r.date || "")} ${escapeHtml(r.trainLabel || r.trainId || "")}</strong>
            <span class="pos-code">${escapeHtml(pos)}</span>
            <div>${escapeHtml(seated)}</div>
          </div>
          <div class="ride-tools">
            ${inEdit ? "" : `<button type="button" class="btn-lite" data-pe-open="${escapeHtml(r.id)}">修正</button>`}
            <button type="button" class="btn-lite" data-share-ride="${escapeHtml(r.id)}">共有</button>
            <button type="button" class="btn-lite btn-del" data-del-ride="${escapeHtml(r.id)}">削除</button>
          </div>
        </div>
        ${inEdit ? renderPastRideEdit(r) : evs ? `<ul class="past-events">${evs}</ul>` : ""}
      </li>`;
    })
    .join("")}</ul>`;
}



/* ===== v7: これまでの記録の修正（操作） ===== */
function pastRide() {
  return pastEdit.rideId ? loadRides().find((r) => r.id === pastEdit.rideId) || null : null;
}

function resetPastEdit() {
  pastEdit.rideId = null;
  pastEdit.eventId = null;
  pastEdit.header = false;
}

function startPastEventEdit(ride, ev) {
  pastEdit.eventId = ev.id;
  pastEdit.header = false;
  pastEdit.station = ev.station || "町田";
  if (ev.type === "seated") pastEdit.seats = ev.seat ? [Number(ev.seat)] : parseSeatNumbers(ev.seats || ev.seatsRaw).slice(0, 1);
  else pastEdit.seats = parseSeatNumbers(Array.isArray(ev.seats) && ev.seats.length ? ev.seats : ev.seatsRaw);
}

function handlePastEditClick(e) {
  const open = e.target.closest("[data-pe-open]");
  if (open) {
    resetPastEdit();
    pastEdit.rideId = open.dataset.peOpen;
    renderPastRides();
    return true;
  }
  if (!pastEdit.rideId) return false;
  const ride = pastRide();
  if (!ride) {
    resetPastEdit();
    return false;
  }
  if (e.target.closest("[data-pe-done]")) {
    resetPastEdit();
    renderPastRides();
    return true;
  }
  const ed = e.target.closest("[data-pe-edit]");
  if (ed) {
    const ev = ride.events.find((x) => x.id === ed.dataset.peEdit);
    if (ev) startPastEventEdit(ride, ev);
    renderPastRides();
    return true;
  }
  const del = e.target.closest("[data-pe-del]");
  if (del) {
    const ev = ride.events.find((x) => x.id === del.dataset.peDel);
    if (ev && confirm(`「${formatEventLine(ev)}」を消しますか？`)) {
      deleteEvent(ride.id, ev.id);
      if (pastEdit.eventId === ev.id) pastEdit.eventId = null;
      renderPastRides();
      showToast("出来事を消しました");
    }
    return true;
  }
  const add = e.target.closest("[data-pe-add]");
  if (add) {
    // 保存を押すまでは記録に入れない（仮の出来事として編集欄だけ開く）
    const type = add.dataset.peAdd === "seated" ? "seated" : "freed";
    pastEdit.eventId = `new:${type}`;
    pastEdit.header = false;
    pastEdit.station = "町田";
    pastEdit.seats = [];
    renderPastRides();
    return true;
  }
  const st = e.target.closest("[data-pe-station]");
  if (st) {
    pastEdit.station = st.dataset.peStation;
    renderPastRides();
    return true;
  }
  const seat = e.target.closest("[data-pe-seat]");
  if (seat) {
    const n = Number(seat.dataset.peSeat);
    const ev = ride.events.find((x) => x.id === pastEdit.eventId);
    const multi = !(ev && ev.type === "seated");
    if (!multi) pastEdit.seats = [n];
    else if (pastEdit.seats.includes(n)) pastEdit.seats = pastEdit.seats.filter((x) => x !== n);
    else pastEdit.seats = [...pastEdit.seats, n].sort((a, b) => a - b);
    renderPastRides();
    return true;
  }
  if (e.target.closest("[data-pe-cancel]")) {
    pastEdit.eventId = null;
    renderPastRides();
    return true;
  }
  if (e.target.closest("[data-pe-save]")) {
    const ev = String(pastEdit.eventId).startsWith("new:")
      ? { id: pastEdit.eventId, type: pastEdit.eventId.slice(4), isNew: true }
      : ride.events.find((x) => x.id === pastEdit.eventId);
    if (!ev) return true;
    if (ev.type === "seated") {
      if (pastEdit.seats.length !== 1) {
        showToast("座った席を1つ選んでください");
        return true;
      }
      if (ev.isNew) {
        addEvent(ride.id, { type: "seated", station: pastEdit.station, seat: pastEdit.seats[0], seatsRaw: String(pastEdit.seats[0]) });
      } else {
      updateEvent(ride.id, ev.id, { type: "seated", station: pastEdit.station, seat: pastEdit.seats[0], seatsRaw: String(pastEdit.seats[0]) });
      }
    } else {
      if (ev.isNew) {
        addEvent(ride.id, { type: "freed", station: pastEdit.station, seats: [...pastEdit.seats], seatsRaw: pastEdit.seats.join("、") });
      } else {
      updateEvent(ride.id, ev.id, { type: "freed", station: pastEdit.station, seats: [...pastEdit.seats], seatsRaw: pastEdit.seats.join("、") });
      }
    }
    pastEdit.eventId = null;
    renderPastRides();
    showToast("修正を保存しました");
    return true;
  }
  if (e.target.closest("[data-pe-header]")) {
    pastEdit.header = true;
    pastEdit.eventId = null;
    const p = ride.position || {};
    pastEdit.pos = { car: p.car || 7, door: p.door || 2, side: p.side === "r" ? "r" : "l", seat: p.seat || 5 };
    renderPastRides();
    return true;
  }
  if (e.target.closest("[data-pe-header-cancel]")) {
    pastEdit.header = false;
    renderPastRides();
    return true;
  }
  for (const [attr, key] of [["peCar", "car"], ["peDoor", "door"], ["pePosSeat", "seat"]]) {
    const b = e.target.closest(`[data-${attr.replace(/[A-Z]/g, (m) => "-" + m.toLowerCase())}]`);
    if (b) {
      pastEdit.pos[key] = Number(b.dataset[attr]);
      renderPastRides();
      return true;
    }
  }
  const side = e.target.closest("[data-pe-side]");
  if (side) {
    pastEdit.pos.side = side.dataset.peSide === "r" ? "r" : "l";
    renderPastRides();
    return true;
  }
  if (e.target.closest("[data-pe-header-save]")) {
    const box = e.target.closest("li") || document;
    const date = box.querySelector("[data-pe-date]")?.value || ride.date;
    const trainId = box.querySelector("[data-pe-train]")?.value || ride.trainId;
    const train = getTrain(trainId);
    const p = pastEdit.pos;
    const code = positionCode(p.car, p.door, p.side, p.seat);
    const patch = {
      date,
      trainId,
      trainLabel: train.official || String(trainId).startsWith("t") ? `${train.label} ${train.dest}行き` : ride.trainLabel || "",
      dep: train.depSagamihara || ride.dep || ""
    };
    if (code) patch.position = { car: p.car, door: p.door, side: p.side, seat: p.seat, code };
    updateRideMeta(ride.id, patch);
    pastEdit.header = false;
    renderPastRides();
    showToast("修正を保存しました");
    return true;
  }
  return false;
}
/* ===== /v7 ===== */

function renderLogUI() {
  const ride = getActiveRide();
  restoreComposerFromDraft(ride);
  renderActiveBanner(ride);
  renderComposer(ride);
  renderTimeline(ride);
  renderPastRides();
  syncLogTrainOptions();
}

function beginEdit(ride, ev) {
  composer.editEventId = ev.id;
  composer.sitPick = false;
  composer.station = ev.station || composer.station;
  composer.note = ev.note || "";
  if (ev.type === "seated") composer.seats = ev.seat ? [Number(ev.seat)] : [];
  else if (ev.type === "freed") composer.seats = Array.isArray(ev.seats) ? ev.seats.map(Number) : [];
  else if (ev.type === "board" && ev.position) {
    logState.car = ev.position.car || logState.car;
    logState.door = ev.position.door || logState.door;
    logState.side = ev.position.side || logState.side;
    logState.seat = ev.position.seat || logState.seat;
    const board = $("#board-form");
    board.hidden = false;
    updateLogCode();
    showToast("立ち位置を直して「乗車を記録」を押すと、この乗車の位置を更新します");
  }
  persistComposerDraft();
  renderLogUI();
}

function clearComposerAfterSave(ride) {
  composer.editEventId = null;
  composer.sitPick = false;
  composer.seats = [];
  composer.note = "";
  composer.station = suggestNext(ride);
  const noteEl = $("#log-note");
  if (noteEl) noteEl.value = "";
  persistComposerDraft();
}

function saveFreedEvent() {
  const ride = getActiveRide();
  if (!ride) {
    showToast("先に乗車を記録してください");
    return;
  }
  if (!composer.station) {
    showToast("駅を選んでください");
    return;
  }
  const note = ($("#log-note") && $("#log-note").value) || composer.note || "";
  composer.note = note;
  if (composer.editEventId) {
    updateEvent(ride.id, composer.editEventId, {
      type: "freed",
      station: composer.station,
      seats: composer.seats,
      note
    });
    showToast(`${composer.station}の記録を直しました`);
  } else {
    addEvent(ride.id, { type: "freed", station: composer.station, seats: [...composer.seats], note });
    const seats = seatsLabel(composer.seats);
    showToast(`${composer.station}${seats ? " " + seats : "の空席"}を記録しました`);
  }
  const updated = getActiveRide();
  clearComposerAfterSave(updated);
  renderLogUI();
}

function saveSeatedEvent(seat) {
  const ride = getActiveRide();
  if (!ride) {
    showToast("先に乗車を記録してください");
    return;
  }
  if (!composer.station) {
    showToast("駅を選んでください");
    return;
  }
  const n = Number(seat);
  if (!n || n < 1 || n > 7) {
    showToast("座った席を1つ選んでください");
    return;
  }
  const note = ($("#log-note") && $("#log-note").value) || composer.note || "";
  composer.note = note;
  if (composer.editEventId) {
    updateEvent(ride.id, composer.editEventId, {
      type: "seated",
      station: composer.station,
      seat: n,
      note
    });
    showToast(`${composer.station}の着席を直しました`);
  } else {
    // v8: 着席を記録したら、その乗車を自動で終了する（降車の記録は不要）
    const station = composer.station;
    // v9: 複数の席が空いて、そのうち1つに座った場合は、空いた席をすべて「空いた」として残す
    if (composer.seats.length >= 2) {
      addEvent(ride.id, { type: "freed", station, seats: [...composer.seats], note: "" , batch: "sit" });
    }
    addEvent(ride.id, { type: "seated", station, seat: n, note, batch: composer.seats.length >= 2 ? "sit" : undefined });
    closeRide(ride.id, { station, reason: "seated" });
    clearDraft();
    composer.editEventId = null;
    composer.sitPick = false;
    composer.seats = [];
    composer.note = "";
    const noteEl = $("#log-note");
    if (noteEl) noteEl.value = "";
    renderLogUI();
    showToast("着席を記録しました。この乗車は自動で終了しました", {
      actionLabel: "取り消し",
      ms: 8000,
      onAction: () => {
        if (getActiveRide()) {
          showToast("別の乗車が記録中のため、取り消せませんでした");
          return;
        }
        reopenRide(ride.id);
        renderLogUI();
        showToast("取り消ししました。この乗車の記録を続けられます");
      }
    });
    return;
  }
  const updated = getActiveRide();
  clearComposerAfterSave(updated);
  renderLogUI();
}

function handleSeatedTap() {
  // v9: 1席だけ選んでいるときはその席に座った、として記録。
  // 複数席、または0席のときは「どの席に座りましたか？」で1つ選んでもらう。
  if (composer.seats.length === 1 && !composer.sitPick) {
    saveSeatedEvent(composer.seats[0]);
    return;
  }
  if (composer.editEventId && composer.seats.length !== 1) {
    showToast("座った席を1つ選んでください");
    return;
  }
  composer.sitPick = true;
  persistComposerDraft();
  renderLogUI();
  showToast("座った席を1つ選んでください");
}

function handleStartRide() {
  // 日付を直していなければ、ページを開いた時ではなく「今」の東京の日付にする
  refreshBoardDate();
  const date = $("#log-date").value || todayTokyo();
  const trainId = $("#log-train").value;
  const train = getTrain(trainId);
  const code = positionCode(logState.car, logState.door, logState.side, logState.seat);
  if (!code) {
    showToast("立ち位置（号車・ドア・左右・席）を選んでください");
    return;
  }
  const active = getActiveRide();
  if (composer.editEventId && active) {
    const ev = active.events.find((e) => e.id === composer.editEventId && e.type === "board");
    if (ev) {
      const position = { car: logState.car, door: logState.door, side: logState.side, seat: logState.seat, code };
      updateEvent(active.id, ev.id, { position, station: ev.station || "相模原" });
      showToast(`立ち位置を ${code} に直しました`);
      $("#board-form").hidden = true;
      composer.editEventId = null;
      persistComposerDraft();
      renderLogUI();
      return;
    }
  }
  const position = { car: logState.car, door: logState.door, side: logState.side, seat: logState.seat, code };
  startRide({
    date,
    trainId,
    trainLabel: `${train.label} ${train.dest}行き`,
    dep: train.depSagamihara,
    position,
    station: "相模原"
  });
  composer.station = suggestNext(getActiveRide());
  composer.seats = [];
  composer.note = "";
  composer.editEventId = null;
  composer.sitPick = false;
  clearBoardDraft();
  boardDateEdited = false;
  boardTrainDay = "";
  refreshBoardDate();
  persistComposerDraft();
  renderLogUI();
  showToast(active ? `前の乗車を終了し、${code} の記録を始めました` : `${code} で乗車を記録しました`);
}

function handleCloseRide() {
  const ride = getActiveRide();
  if (!ride) return;
  if (!confirm("この乗車の記録を終了しますか？")) return;
  // v8: 降車駅は東神奈川（この通勤で降りる駅）。乗車駅の相模原にはしない
  closeRide(ride.id, { station: "東神奈川", reason: "alighted" });
  clearDraft();
  composer.editEventId = null;
  composer.sitPick = false;
  composer.seats = [];
  renderLogUI();
  showToast("乗車の記録を終了しました");
}

function lastMeaningfulStation(ride) {
  const ev = [...(ride.events || [])].reverse().find((e) => e.station && e.type !== "close");
  return ev?.station || "";
}

async function shareRides(rides) {
  const list = Array.isArray(rides) ? rides : rides ? [rides] : loadRides();
  if (!list.length) {
    showToast("共有する記録がありません");
    return;
  }
  const text = shareText(list);
  if (navigator.share) {
    try {
      await navigator.share({ title: "座れっぱなし 乗車記録", text });
      showToast("共有シートを開きました");
      return;
    } catch (err) {
      if (err && err.name === "AbortError") return;
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    showToast("共有文をコピーしました。チャットに貼って送れます");
  } catch {
    $("#import-box").hidden = false;
    $("#import-paste").value = text;
    $("#import-paste").select();
    showToast("コピーできないときは、枠の中を長押ししてコピーしてください");
  }
}

document.addEventListener("click", (e) => {
  if (handlePastEditClick(e)) return;
  const trainBtn = e.target.closest("[data-train]");
  if (trainBtn) {
    state.trainId = trainBtn.dataset.train;
    state.focusCar = null;
    render();
    return;
  }
  const modeBtn = e.target.closest("[data-mode]");
  if (modeBtn) {
    state.mode = modeBtn.dataset.mode;
    state.focusCar = null;
    render();
    return;
  }
  const carBtn = e.target.closest("#cars [data-car], .car-list [data-car]");
  if (carBtn && carBtn.closest("#cars")) {
    state.focusCar = Number(carBtn.dataset.car);
    render();
    document.querySelector("#journey-section")?.scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }

  const choice = e.target.closest("#board-form .choice, #log-car .choice, #log-door .choice, #log-side .choice, #log-seat .choice");
  if (choice && choice.closest("#board-form")) {
    const group = choice.parentElement?.dataset.log;
    const val = choice.dataset.value;
    if (group === "car" || group === "door" || group === "seat") logState[group] = Number(val);
    else if (group === "side") logState.side = val;
    updateLogCode();
    return;
  }

  const stChip = e.target.closest("#log-stations .chip");
  if (stChip) {
    composer.station = stChip.dataset.station;
    persistComposerDraft();
    renderLogUI();
    return;
  }

  const seatBtn = e.target.closest("#log-seats [data-seat]");
  if (seatBtn) {
    const n = Number(seatBtn.dataset.seat);
    const multi = $("#log-seats")?.dataset.multi !== "0";
    if (multi) {
      if (composer.seats.includes(n)) composer.seats = composer.seats.filter((x) => x !== n);
      else composer.seats = [...composer.seats, n].sort((a, b) => a - b);
    } else {
      composer.seats = [n];
    }
    persistComposerDraft();
    renderSeatButtons($("#log-seats"), composer.seats, { multi, prefix: "seat" });
    return;
  }

  const sitBtn = e.target.closest("#sit-pick-seats [data-sit]");
  if (sitBtn) {
    saveSeatedEvent(Number(sitBtn.dataset.sit));
    return;
  }

  const editEv = e.target.closest("[data-edit-ev]");
  if (editEv) {
    const ride = getActiveRide();
    const ev = ride?.events.find((x) => x.id === editEv.dataset.editEv);
    if (ride && ev) beginEdit(ride, ev);
    return;
  }

  const delEv = e.target.closest("[data-del-ev]");
  if (delEv) {
    const ride = getActiveRide();
    if (!ride) return;
    if (confirm("この出来事を消しますか？")) {
      deleteEvent(ride.id, delEv.dataset.delEv);
      if (composer.editEventId === delEv.dataset.delEv) {
        composer.editEventId = null;
        clearDraft();
      }
      renderLogUI();
      showToast("出来事を消しました");
    }
    return;
  }

  const delRide = e.target.closest("[data-del-ride]");
  if (delRide) {
    if (confirm("この乗車の記録を消しますか？")) {
      deleteRide(delRide.dataset.delRide);
      renderLogUI();
      showToast("記録を消しました");
    }
    return;
  }

  const shareRide = e.target.closest("[data-share-ride]");
  if (shareRide) {
    const ride = loadRides().find((r) => r.id === shareRide.dataset.shareRide);
    shareRides(ride ? [ride] : []);
    return;
  }

  if (e.target.closest("#btn-show-board")) {
    $("#board-form").hidden = false;
    $("#board-form").scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }
});

$("#log-date")?.addEventListener("change", () => {
  boardDateEdited = $("#log-date").value !== todayTokyo();
  persistBoardDraft();
});
// 開きっぱなしのページや、スリープから戻ったときも日付を今日に合わせる
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") {
    refreshBoardDate();
    if (autoCloseStaleRides(todayTokyo())) renderLogUI();
  }
});
window.addEventListener("pageshow", refreshBoardDate);
$("#log-train")?.addEventListener("change", () => {
  boardTrainDay = todayTokyo();
  persistBoardDraft();
});
$("#log-note")?.addEventListener("input", () => {
  composer.note = $("#log-note").value;
  persistComposerDraft();
});

$("#btn-start-ride")?.addEventListener("click", handleStartRide);
$("#btn-freed")?.addEventListener("click", saveFreedEvent);
$("#btn-seated")?.addEventListener("click", handleSeatedTap);
$("#btn-close-ride")?.addEventListener("click", handleCloseRide);
$("#btn-edit-cancel")?.addEventListener("click", () => {
  composer.editEventId = null;
  composer.sitPick = false;
  const ride = getActiveRide();
  if (ride) $("#board-form").hidden = true;
  persistComposerDraft();
  renderLogUI();
});

$("#btn-other-train").addEventListener("click", () => {
  const raw = $("#other-dep").value;
  if (!raw) return;
  const [hh, mm] = raw.split(":");
  const id = `t${hh}${mm}`;
  const label = `${Number(hh)}:${mm}`;
  const hit = TRAIN_ORDER.find((tid) => TRAINS[tid].depSagamihara === label);
  state.trainId = hit || id;
  state.focusCar = null;
  render();
});

$("#btn-share")?.addEventListener("click", () => shareRides(loadRides()));

$("#btn-export").addEventListener("click", () => {
  const data = JSON.stringify(exportPayload(), null, 2);
  const blob = new Blob([data], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `suwareru-yokohama-logs-${todayTokyo()}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
  showToast("JSONを保存しました");
});

$("#btn-copy").addEventListener("click", async () => {
  const data = JSON.stringify(exportPayload(), null, 2);
  try {
    await navigator.clipboard.writeText(data);
    showToast("JSONをコピーしました。チャットに貼って送れます");
  } catch {
    $("#import-box").hidden = false;
    $("#import-paste").value = data;
    $("#import-paste").select();
    showToast("コピーできないときは、枠の中を長押ししてコピーしてください");
  }
});

$("#btn-import").addEventListener("click", () => {
  $("#import-box").hidden = false;
  $("#import-file").click();
});

$("#import-file").addEventListener("change", async (e) => {
  const file = e.target.files && e.target.files[0];
  e.target.value = "";
  if (!file) return;
  try {
    const added = importPayload(JSON.parse(await file.text()));
    renderLogUI();
    showToast(`${added}件を取り込みました`);
  } catch {
    showToast("取り込みに失敗しました。JSONを確認してください");
  }
});

$("#btn-import-apply").addEventListener("click", () => {
  try {
    const added = importPayload(JSON.parse($("#import-paste").value));
    $("#import-paste").value = "";
    $("#import-box").hidden = true;
    renderLogUI();
    showToast(`${added}件を取り込みました`);
  } catch {
    showToast("取り込みに失敗しました。JSONを確認してください");
  }
});

$("#btn-clear").addEventListener("click", () => {
  if (confirm("この端末に保存した乗車記録をすべて消しますか？")) {
    clearAllLogs();
    composer.editEventId = null;
    composer.seats = [];
    composer.note = "";
    renderLogUI();
    showToast("記録を消しました");
  }
});

function showUpdateBanner(text, actionLabel, onClick) {
  const bar = $("#update-banner");
  if (!bar) return;
  $("#update-banner-text").textContent = text;
  const btn = $("#btn-update-app");
  if (actionLabel) {
    btn.hidden = false;
    btn.textContent = actionLabel;
    btn.onclick = onClick;
  } else {
    btn.hidden = true;
  }
  bar.hidden = false;
}

$("#year").textContent = String(new Date().getFullYear());

if ("serviceWorker" in navigator) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  let refreshing = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController || refreshing) return;
    refreshing = true;
    showUpdateBanner("アプリを更新しました", "再読み込み", () => location.reload());
    location.reload();
  });
  navigator.serviceWorker.register("./sw.js").then((reg) => {
    const suggest = () => {
      showUpdateBanner("新しい版があります", "更新する", () => {
        if (reg.waiting) reg.waiting.postMessage({ type: "SKIP_WAITING" });
        else location.reload();
      });
    };
    if (reg.waiting) suggest();
    reg.addEventListener("updatefound", () => {
      const sw = reg.installing;
      sw?.addEventListener("statechange", () => {
        if (sw.state === "installed" && navigator.serviceWorker.controller) suggest();
      });
    });
  }).catch(() => {});
}

autoCloseStaleRides(todayTokyo());
initBoardForm();
render();
