import {
  TRAINS,
  TRAIN_ORDER,
  USUAL_CAR,
  TRANSFER_CAR_YOKOHAMA,
  TRANSFER_CAR_KEIHIN,
  KEIHIN,
  LOG_STATIONS,
  allCars,
  recommend,
  pct,
  initModel,
  getTrain,
  isKnownTrainId,
  trainTimeFactor,
  positionCode
} from "./model.js";

await initModel();

const LOG_KEY = "suwareru-yokohama-logs-v4";
const REPORT_KEY = "suwareru-yokohama-reports-v1";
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

function loadLogs() {
  try {
    const cur = JSON.parse(localStorage.getItem(LOG_KEY) || "[]");
    if (Array.isArray(cur) && cur.length) return cur;
  } catch {
    /* fall through to migrate */
  }
  try {
    const old = JSON.parse(localStorage.getItem(REPORT_KEY) || "[]");
    if (!Array.isArray(old) || !old.length) return [];
    const migrated = old.map((r, i) => ({
      id: `migrated-${r.ts || i}`,
      date: r.ts ? new Date(r.ts).toLocaleDateString("en-CA", { timeZone: "Asia/Tokyo" }) : "",
      trainId: r.trainId || "",
      trainLabel: r.trainLabel || "",
      position: r.car ? { car: r.car, door: null, side: "", seat: null, code: `${r.car}` } : null,
      freed: r.station ? [{ station: r.station, seats: "", note: "" }] : [],
      seated: r.result === "seated",
      seatedAt: r.station || "",
      seatedSeat: "",
      note: "以前の簡易記録から移行",
      ts: r.ts || new Date().toISOString(),
      migrated: true
    }));
    localStorage.setItem(LOG_KEY, JSON.stringify(migrated));
    return migrated;
  } catch {
    return [];
  }
}

function saveLogs(logs) {
  localStorage.setItem(LOG_KEY, JSON.stringify(logs));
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
  seat: 5,
  seated: "",
  freed: {}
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
  $("#reports-view").innerHTML = renderLogs();
  syncLogTrainOptions();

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
        <p class="trade-bonus">新横浜のあと ${pct(usual.atShinYokohama.p)}（${usual.atShinYokohama.mark}）· 参考</p>
        <p class="trade-walk">${usual.transferWalk.label}</p>
      </article>
      <article class="trade-col ${same ? "is-same" : "is-best"}">
        <p class="trade-kicker">${same ? "この視点でも同じ" : "この視点のおすすめ"}</p>
        <p class="trade-car">${best.car}<span>号車</span></p>
        <p class="trade-why">${same ? "乗換最短と、町田での空きが両立しやすい" : tradeWhy(best)}</p>
        <p class="trade-machida"><strong>${pct(best.atMachida.p)}</strong><span class="trade-mark">${bestMark}</span></p>
        <p class="trade-machida-cap">町田で座れる見込み</p>
        <p class="trade-bonus">新横浜のあと ${pct(best.atShinYokohama.p)}（${best.atShinYokohama.mark}）· 参考</p>
        <p class="trade-walk">${best.transferWalk.label}</p>
      </article>
    </div>
    <p class="trade-note">${same ? sameNote(usual, cars, factor) : tradeNote(best, usual)}</p>
  `;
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
      <span class="car-p">${pct(c.atMachida.p)}<small>町田</small><span class="car-bonus">${pct(c.atShinYokohama.p)} 新横浜</span></span>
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

function alightBars(s, focusCar) {
  const max = Math.max(...s.shares);
  return `<div class="alight-row" aria-label="号車ごとの降車の集まりやすさ">
    ${s.shares
      .map((v, i) => {
        const car = i + 1;
        const h = Math.max(4, Math.round((v / max) * 22));
        const cls = [
          "abar",
          car === focusCar ? "is-me" : "",
          v >= max * 0.85 ? "is-hot" : ""
        ].filter(Boolean).join(" ");
        return `<span class="${cls}" style="height:${h}px" title="${car}号車"></span>`;
      })
      .join("")}
  </div>
  <p class="alight-cap">1 → 8　濃い棒ほど降りやすい（推定）</p>`;
}

function extraHint(s, focus, factor) {
  if (s.name === "町田" && focus.car === USUAL_CAR) {
    if (factor < 0.95) {
      return `<p class="j-hint">ピーク便ではだいたい2回に1回、として校正しています。この便は早い時間の目安として、降りる人を少なめに見ています（11/19の観測）。</p>`;
    }
    return `<p class="j-hint">ここで座るのがだいたい2回に1回、としていつもの号車を校正しています。7号車は中央改札の階段側です。</p>`;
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
            ${alightBars(s, focus.car)}
            ${s.isFocusCarHot ? `<p class="j-hot">${focus.car}号車はこの駅の降車が集まりやすい側です。</p>` : ""}
            ${extraHint(s, focus, factor)}
          </div>
        </li>`;
    })
    .join("");
  return `
    <header class="section-h">
      <h3>${focus.car}号車の見通し</h3>
      <p>数字は「その駅を出発する時点で、すでに座れている見込み」です。主に見たいのは町田です。棒グラフは、その駅で降りる人が集まりやすい号車（推定）です。</p>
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

function formatLogLine(r) {
  const pos = r.position?.code || (r.position?.car ? `${r.position.car}号車` : "立ち位置なし");
  const seated = r.seated === true
    ? `座れた${r.seatedAt ? "（" + r.seatedAt + (r.seatedSeat ? " " + r.seatedSeat + "番" : "") + "）" : ""}`
    : r.seated === false
      ? "座れなかった"
      : "着席不明";
  const freed = (r.freed || [])
    .map((f) => f.station + (f.seats ? "(" + f.seats + ")" : ""))
    .join("、");
  return `${r.date || ""} · ${r.trainLabel || r.trainId || ""} · ${pos} · <strong>${seated}</strong>${freed ? " · 空き: " + freed : ""}${r.note ? " · " + escapeHtml(r.note) : ""}`;
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderLogs() {
  const list = loadLogs().slice().sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.ts).localeCompare(String(a.ts)));
  if (!list.length) return `<p class="muted">まだ記録はありません。結果はこの端末の中だけに保存します。</p>`;
  return `<ul class="report-list">${list
    .map((r) => `<li><div class="log-line">${formatLogLine(r)}</div><button type="button" class="btn-lite btn-del" data-del-log="${escapeHtml(r.id)}">削除</button></li>`)
    .join("")}</ul>`;
}

function showToast(text) {
  const toast = $("#toast");
  toast.hidden = false;
  toast.textContent = text;
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => {
    toast.hidden = true;
  }, 2600);
}

function doorLabel(d) {
  return { 1: "1–2番", 2: "2–3番", 3: "3–4番" }[d] || `${d}`;
}

function updateLogCode() {
  const code = positionCode(logState.car, logState.door, logState.side, logState.seat);
  $("#log-code").textContent = code || "—";
  const setOn = (root, val) => {
    root.querySelectorAll(".choice").forEach((b) => {
      b.classList.toggle("is-on", String(b.dataset.value) === String(val));
    });
  };
  setOn($("#log-car"), logState.car);
  setOn($("#log-door"), logState.door);
  setOn($("#log-side"), logState.side);
  setOn($("#log-seat"), logState.seat);
  setOn($("#log-seated"), logState.seated);
  const showSeat = logState.seated === "yes";
  $("#log-seated-at-wrap").hidden = !showSeat;
  $("#log-seated-seat-wrap").hidden = !showSeat;
}

function renderFreedDetails() {
  const box = $("#log-freed-details");
  const names = Object.keys(logState.freed);
  $("#log-freed").querySelectorAll(".chip").forEach((ch) => {
    ch.classList.toggle("is-on", names.includes(ch.dataset.station));
  });
  if (!names.length) {
    box.innerHTML = "";
    return;
  }
  box.innerHTML = names
    .map((st) => {
      const v = logState.freed[st] || "";
      return `<label class="freed-seat">${escapeHtml(st)}で空いた座席（任意）
        <input type="text" data-freed-seat="${escapeHtml(st)}" value="${escapeHtml(v)}" maxlength="20" placeholder="例: 6、端の7">
      </label>`;
    })
    .join("");
}

function initLogForm() {
  $("#log-date").value = todayTokyo();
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
  $("#log-freed").innerHTML = LOG_STATIONS.map(
    (st) => `<button type="button" class="chip" data-station="${st}">${st}</button>`
  ).join("");
  $("#log-seated-at").innerHTML = LOG_STATIONS.map((st) => `<option value="${st}">${st}</option>`).join("");
  $("#log-seated-at").value = "町田";
  syncLogTrainOptions(true);
  updateLogCode();
  renderFreedDetails();
}

function syncLogTrainOptions(forceDefault) {
  const sel = $("#log-train");
  const prev = sel.value;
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
  if (forceDefault || !prev) sel.value = TRAINS[curId] || String(curId).startsWith("t") ? curId : "814";
  else if ([...sel.options].some((o) => o.value === prev)) sel.value = prev;
  else sel.value = TRAINS[curId] ? curId : "814";
}

function exportPayload() {
  return {
    app: "suwareru-yokohama",
    version: 4,
    exportedAt: new Date().toISOString(),
    logs: loadLogs()
  };
}

function addLogFromForm() {
  const date = $("#log-date").value;
  if (!date) {
    showToast("日付を入れてください");
    return;
  }
  const trainId = $("#log-train").value;
  const train = getTrain(trainId);
  const code = positionCode(logState.car, logState.door, logState.side, logState.seat);
  const freed = Object.entries(logState.freed).map(([station, seats]) => ({
    station,
    seats: String(seats || "").trim(),
    note: ""
  }));
  const seated = logState.seated === "yes" ? true : logState.seated === "no" ? false : null;
  if (seated === null) {
    showToast("座れたか、座れなかったかを選んでください");
    return;
  }
  const entry = {
    id: `${date}-${code || "x"}-${Date.now()}`,
    date,
    trainId,
    trainLabel: `${train.label} ${train.dest}行き`,
    dep: train.depSagamihara,
    position: {
      car: logState.car,
      door: logState.door,
      side: logState.side,
      seat: logState.seat,
      code
    },
    freed,
    seated,
    seatedAt: seated ? $("#log-seated-at").value : "",
    seatedSeat: seated ? $("#log-seated-seat").value.trim() : "",
    note: $("#log-note").value.trim(),
    ts: new Date().toISOString()
  };
  const logs = loadLogs();
  logs.push(entry);
  saveLogs(logs);
  $("#log-note").value = "";
  logState.freed = {};
  logState.seated = "";
  renderFreedDetails();
  updateLogCode();
  render();
  showToast(`${entry.date} ${code} を記録しました`);
}

function mergeImportedLogs(incoming) {
  let list = incoming;
  if (incoming && Array.isArray(incoming.logs)) list = incoming.logs;
  if (!Array.isArray(list)) throw new Error("JSONの形が違います");
  const cur = loadLogs();
  const ids = new Set(cur.map((x) => x.id));
  let added = 0;
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const id = item.id || `imp-${item.date || ""}-${item.ts || Date.now()}-${added}`;
    if (ids.has(id)) continue;
    cur.push({ ...item, id });
    ids.add(id);
    added += 1;
  }
  saveLogs(cur);
  return added;
}

document.addEventListener("click", (e) => {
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
  const del = e.target.closest("[data-del-log]");
  if (del) {
    const id = del.dataset.delLog;
    if (confirm("この記録を消しますか？")) {
      saveLogs(loadLogs().filter((x) => x.id !== id));
      render();
      showToast("記録を消しました");
    }
    return;
  }
  const choice = e.target.closest("#log-form .choice");
  if (choice) {
    const group = choice.parentElement?.dataset.log;
    const val = choice.dataset.value;
    if (group === "car" || group === "door" || group === "seat") logState[group] = Number(val);
    else if (group === "side" || group === "seated") logState[group] = val;
    updateLogCode();
    return;
  }
  const chip = e.target.closest("#log-freed .chip");
  if (chip) {
    const st = chip.dataset.station;
    if (st in logState.freed) delete logState.freed[st];
    else logState.freed[st] = "";
    renderFreedDetails();
    if (!(st in logState.freed) && $("#log-seated-at").value === st) {
      /* keep */
    }
    if (st in logState.freed && logState.seated === "yes") {
      $("#log-seated-at").value = st;
    }
    return;
  }
});

$("#log-freed-details").addEventListener("input", (e) => {
  const inp = e.target.closest("[data-freed-seat]");
  if (!inp) return;
  const st = inp.dataset.freedSeat;
  if (st in logState.freed) logState.freed[st] = inp.value;
});

$("#log-form").addEventListener("submit", (e) => {
  e.preventDefault();
  addLogFromForm();
});

$("#btn-other-train").addEventListener("click", () => {
  const raw = $("#other-dep").value;
  if (!raw) return;
  const [hh, mm] = raw.split(":");
  const id = `t${hh}${mm}`;
  const preset = TRAIN_ORDER.find((tid) => TRAINS[tid].depSagamihara === `${Number(hh)}:${mm}` || TRAINS[tid].depSagamihara === `${hh}:${mm}`.replace(/^0/, ""));
  // Map 07:10 -> 7:10 etc.
  const label = `${Number(hh)}:${mm}`;
  const hit = TRAIN_ORDER.find((tid) => TRAINS[tid].depSagamihara === label);
  state.trainId = hit || id;
  state.focusCar = null;
  render();
});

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
    const text = await file.text();
    const added = mergeImportedLogs(JSON.parse(text));
    render();
    showToast(`${added}件を取り込みました`);
  } catch {
    showToast("取り込みに失敗しました。JSONを確認してください");
  }
});

$("#btn-import-apply").addEventListener("click", () => {
  try {
    const added = mergeImportedLogs(JSON.parse($("#import-paste").value));
    $("#import-paste").value = "";
    $("#import-box").hidden = true;
    render();
    showToast(`${added}件を取り込みました`);
  } catch {
    showToast("取り込みに失敗しました。JSONを確認してください");
  }
});

$("#btn-clear").addEventListener("click", () => {
  if (confirm("この端末に保存した乗車記録をすべて消しますか？")) {
    localStorage.removeItem(LOG_KEY);
    localStorage.removeItem(REPORT_KEY);
    render();
    showToast("記録を消しました");
  }
});

$("#year").textContent = String(new Date().getFullYear());

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}

initLogForm();
render();
