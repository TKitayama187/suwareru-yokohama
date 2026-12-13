/**
 * 乗車記録（v7）。乗車・空席・着席をイベントとしてその場で localStorage に保存する。
 * サーバーには送らない。v4 の一括記録は起動時に移行する。
 */

export const APP_ID = "suwareru-yokohama";
export const DATA_VERSION = 6;
export const RIDES_KEY = "suwareru-yokohama-rides-v5";
export const DRAFT_KEY = "suwareru-yokohama-draft-v5";
export const BOARD_DRAFT_KEY = "suwareru-yokohama-board-draft-v5";
export const LOG_V4_KEY = "suwareru-yokohama-logs-v4";
export const REPORT_KEY = "suwareru-yokohama-reports-v1";
export const MIGRATION_FLAG = "suwareru-yokohama-migrated-v4-to-v5";
export const DATEFIX_FLAG = "suwareru-yokohama-datefix-v6";

function storage() {
  return globalThis.localStorage;
}

function readJson(key, fallback) {
  try {
    const raw = storage().getItem(key);
    if (raw == null || raw === "") return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  storage().setItem(key, JSON.stringify(value));
}

export function nowIso() {
  return new Date().toISOString();
}

/** 日時を Asia/Tokyo の YYYY-MM-DD にする（不正な値は空文字） */
export function tokyoDateOf(input = new Date()) {
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-CA", { timeZone: "Asia/Tokyo" });
}

/**
 * v6: 日付がずれて保存された乗車の日付を、乗車開始時刻（startedAt）の東京の日付に直す。
 * 不具合（v5）では、前回の下書きの日付が残ったまま新しい乗車が保存された。
 * v4→v5 の移行で作られた記録（migratedFrom あり）は startedAt が移行時刻なので触らない。
 * v7: 過去の記録の画面で日付を手で直した乗車（dateFixedByUser）も触らない。
 * id は変えない。元の日付は dateCorrectedFrom に残す。何度かけても結果は同じ。
 */
export function correctStaleRideDates(rides) {
  let changed = 0;
  const out = (rides || []).map((r) => {
    if (!r || typeof r !== "object" || r.migratedFrom != null || r.dateFixedByUser || !r.startedAt) return r;
    const actual = tokyoDateOf(r.startedAt);
    if (!actual || r.date === actual) return r;
    changed += 1;
    return { ...r, date: actual, dateCorrectedFrom: r.date || "" };
  });
  return { rides: out, changed };
}


export function newId(prefix = "id") {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** "1、7" / "3番と4番" / "端の7" / [1,7] から 1〜7 の配列を取り出す */
export function parseSeatNumbers(text) {
  if (Array.isArray(text)) {
    return uniqueSeats(text.map((n) => Number(n)));
  }
  const s = String(text ?? "");
  const nums = [];
  for (const m of s.matchAll(/[1-7]/g)) {
    const n = Number(m[0]);
    if (!nums.includes(n)) nums.push(n);
  }
  return nums;
}

function uniqueSeats(arr) {
  const out = [];
  for (const n of arr) {
    if (Number.isInteger(n) && n >= 1 && n <= 7 && !out.includes(n)) out.push(n);
  }
  return out;
}

export function seatsLabel(seats) {
  const nums = parseSeatNumbers(seats);
  if (!nums.length) return "";
  return nums.map((n) => `${n}番`).join("、");
}

/**
 * 元の座席メモに数字以外の情報が残っていれば、それを失わないよう取り出す。
 * 例: "端の7" → "端の"
 */
export function leftoverSeatNote(text, seats) {
  if (text == null) return "";
  if (Array.isArray(text)) return "";
  let s = String(text).trim();
  if (!s) return "";
  const nums = seats || parseSeatNumbers(s);
  const compact = nums.join("");
  const onlyNums = s.replace(/[1-7]/g, "").replace(/[\s,、・と番席および及び]/g, "");
  if (!onlyNums) return "";
  if (s.replace(/\s/g, "") === compact || s === nums.join("、") || s === nums.join(",")) return "";
  return s;
}

export function migrateV4Log(log) {
  const ts = log.ts || nowIso();
  const position = log.position || null;
  const events = [];
  events.push({
    id: `${log.id || newId("ride")}-board`,
    type: "board",
    ts,
    station: "相模原",
    position,
    note: ""
  });
  for (const [i, f] of (log.freed || []).entries()) {
    const seats = parseSeatNumbers(f.seats);
    const extra = leftoverSeatNote(f.seats, seats);
    const noteParts = [f.note, extra].filter(Boolean);
    events.push({
      id: `${log.id || "log"}-freed-${i}`,
      type: "freed",
      ts,
      station: f.station || "",
      seats,
      seatsRaw: f.seats == null || f.seats === "" ? "" : String(f.seats),
      note: noteParts.join(" / ")
    });
  }
  if (log.seated === true) {
    const seatNums = parseSeatNumbers(log.seatedSeat);
    events.push({
      id: `${log.id || "log"}-seated`,
      type: "seated",
      ts,
      station: log.seatedAt || "",
      seat: seatNums[0] ?? null,
      seatsRaw: log.seatedSeat == null || log.seatedSeat === "" ? "" : String(log.seatedSeat),
      note: leftoverSeatNote(log.seatedSeat, seatNums)
    });
  }
  events.push({
    id: `${log.id || "log"}-close`,
    type: "close",
    ts,
    station: log.seatedAt || lastStationOf(events) || "",
    reason: "migrated",
    note: ""
  });
  const derived = deriveSeated({ events });
  return {
    id: log.id || newId("ride"),
    date: log.date || "",
    trainId: log.trainId || "",
    trainLabel: log.trainLabel || "",
    dep: log.dep || "",
    position,
    status: "closed",
    startedAt: ts,
    closedAt: ts,
    closeReason: "migrated",
    events,
    seated: log.seated === true ? true : log.seated === false ? false : derived.seated,
    seatedAt: log.seatedAt || derived.seatedAt,
    seatedSeat: log.seatedSeat || derived.seatedSeat,
    note: log.note || "",
    ts,
    migratedFrom: 4
  };
}

function lastStationOf(events) {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    if (events[i].station) return events[i].station;
  }
  return "";
}

export function deriveSeated(ride) {
  const ev = [...(ride.events || [])].reverse().find((e) => e.type === "seated");
  if (!ev) return { seated: false, seatedAt: "", seatedSeat: "" };
  const seat = ev.seat ?? (parseSeatNumbers(ev.seats)[0] ?? ev.seatsRaw ?? "");
  return {
    seated: true,
    seatedAt: ev.station || "",
    seatedSeat: seat === null || seat === undefined ? "" : String(seat)
  };
}

function migrateV1Reports(old) {
  if (!Array.isArray(old) || !old.length) return [];
  return old.map((r, i) =>
    migrateV4Log({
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
      ts: r.ts || nowIso()
    })
  );
}

export function loadRides() {
  let rides = readJson(RIDES_KEY, []);
  if (!Array.isArray(rides)) rides = [];
  if (storage().getItem(DATEFIX_FLAG) !== "1") {
    const fixed = correctStaleRideDates(rides);
    if (fixed.changed) {
      rides = fixed.rides;
      writeJson(RIDES_KEY, rides);
    }
    storage().setItem(DATEFIX_FLAG, "1");
  }
  if (storage().getItem(MIGRATION_FLAG) === "1") return rides;

  const ids = new Set(rides.map((r) => r.id));
  const v4 = readJson(LOG_V4_KEY, []);
  const incoming = Array.isArray(v4) && v4.length ? v4.map(migrateV4Log) : migrateV1Reports(readJson(REPORT_KEY, []));
  let added = 0;
  for (const ride of incoming) {
    if (!ride || ids.has(ride.id)) continue;
    rides.push(ride);
    ids.add(ride.id);
    added += 1;
  }
  writeJson(RIDES_KEY, rides);
  storage().setItem(MIGRATION_FLAG, "1");
  return rides;
}

export function saveRides(rides) {
  writeJson(RIDES_KEY, rides);
  return rides;
}

export function getActiveRide(rides = loadRides()) {
  return rides.find((r) => r.status === "in-progress") || null;
}

export function getRide(rideId, rides = loadRides()) {
  return rides.find((r) => r.id === rideId) || null;
}

function patchRide(rideId, fn) {
  const rides = loadRides();
  const idx = rides.findIndex((r) => r.id === rideId);
  if (idx < 0) throw new Error("ride not found");
  const next = fn(rides[idx]);
  rides[idx] = next;
  saveRides(rides);
  return next;
}

/**
 * 終了イベントの駅。乗車駅（相模原）は入れない。最後の出来事が乗車なら空にする（v8）。
 */
function lastNonBoardStation(events) {
  const ev = [...(events || [])].reverse().find((e) => e.station && e.type !== "board" && e.type !== "close");
  return ev?.station || "";
}

export function closeRide(rideId, { station = "", reason = "alighted", ts, note = "" } = {}) {
  return patchRide(rideId, (ride) => {
    if (ride.status !== "in-progress") return ride;
    const at = ts || nowIso();
    const events = ride.events.concat([
      {
        id: newId("ev"),
        type: "close",
        ts: at,
        station: station || lastNonBoardStation(ride.events) || "",
        reason,
        note
      }
    ]);
    const derived = deriveSeated({ events });
    return {
      ...ride,
      events,
      status: "closed",
      closedAt: at,
      closeReason: reason,
      seated: derived.seated,
      seatedAt: derived.seatedAt,
      seatedSeat: derived.seatedSeat,
      ts: at
    };
  });
}

export function startRide({ date, trainId, trainLabel, dep, position, station = "相模原", note = "", ts } = {}) {
  const rides = loadRides();
  const active = rides.find((r) => r.status === "in-progress");
  // v8: 前の乗車が記録中なら自動で終了（終了理由 auto）
  if (active) closeRide(active.id, { reason: "auto", station: lastNonBoardStation(active.events) });
  const at = ts || nowIso();
  const ride = {
    id: newId(`ride-${date || "x"}-${position?.code || "pos"}`),
    date: date || "",
    trainId: trainId || "",
    trainLabel: trainLabel || "",
    dep: dep || "",
    position: position || null,
    status: "in-progress",
    startedAt: at,
    closedAt: null,
    closeReason: "",
    events: [
      {
        id: newId("ev"),
        type: "board",
        ts: at,
        station,
        position: position || null,
        note
      }
    ],
    seated: false,
    seatedAt: "",
    seatedSeat: "",
    note: "",
    ts: at
  };
  const all = loadRides();
  all.push(ride);
  saveRides(all);
  return ride;
}

export function addEvent(rideId, event) {
  const ev = {
    id: event.id || newId("ev"),
    type: event.type,
    ts: event.ts || nowIso(),
    station: event.station || "",
    note: event.note || ""
  };
  if (event.type === "freed") {
    ev.seats = uniqueSeats(event.seats || parseSeatNumbers(event.seatsRaw));
    if (event.seatsRaw) ev.seatsRaw = String(event.seatsRaw);
  }
  if (event.type === "seated") {
    const seat = event.seat ?? parseSeatNumbers(event.seats || event.seatsRaw)[0] ?? null;
    ev.seat = seat;
    if (event.seatsRaw) ev.seatsRaw = String(event.seatsRaw);
  }
  if (event.type === "board") ev.position = event.position || null;
  if (event.batch) ev.batch = event.batch;
  if (event.type === "close") ev.reason = event.reason || "alighted";
  return patchRide(rideId, (ride) => {
    const events = ride.events.concat([ev]);
    const derived = deriveSeated({ events });
    const next = { ...ride, events, ts: ev.ts, ...derived };
    if (event.type === "board" && event.position) next.position = event.position;
    return next;
  });
}

export function updateEvent(rideId, eventId, patch) {
  return patchRide(rideId, (ride) => {
    const events = ride.events.map((e) => {
      if (e.id !== eventId) return e;
      const next = { ...e, ...patch, id: e.id, type: patch.type || e.type };
      if (next.type === "freed") {
        next.seats = uniqueSeats(patch.seats ?? e.seats ?? []);
        if (patch.seat) next.seats = uniqueSeats(next.seats.concat([Number(patch.seat)]));
        delete next.seat;
      }
      if (next.type === "seated") {
        next.seat = patch.seat ?? e.seat ?? null;
        delete next.seats;
      }
      return next;
    });
    const derived = deriveSeated({ events });
    const next = { ...ride, events, ts: nowIso(), ...derived };
    const board = events.find((e) => e.type === "board");
    if (board?.position) next.position = board.position;
    return next;
  });
}

export function deleteEvent(rideId, eventId) {
  return patchRide(rideId, (ride) => {
    const events = ride.events.filter((e) => e.id !== eventId);
    const derived = deriveSeated({ events });
    return { ...ride, events, ts: nowIso(), ...derived };
  });
}

/**
 * v7: 過去の乗車の、乗車そのものの項目（日付・電車・立ち位置）を直す。
 * 立ち位置を直したときは、乗車イベントの位置も同じにする。id は変えない。
 */
export function updateRideMeta(rideId, patch = {}) {
  return patchRide(rideId, (ride) => {
    let next = { ...ride, ...patch, id: ride.id };
    if (patch.date !== undefined && patch.date !== ride.date) next.dateFixedByUser = true;
    if (patch.position) {
      next.events = (ride.events || []).map((e) =>
        e.type === "board" ? { ...e, position: patch.position } : e
      );
    }
    next.metaEditedAt = nowIso();
    return next;
  });
}

/**
 * v8: 着席で自動終了した乗車を、取り消しで記録中に戻す。
 * 最後の出来事が「着席のため自動終了」の close なら、それと直前の着席を取り除く。
 */
export function reopenRide(rideId) {
  return patchRide(rideId, (ride) => {
    if (ride.status !== "closed") return ride;
    const events = [...(ride.events || [])];
    const last = events[events.length - 1];
    if (last && last.type === "close" && last.reason === "seated") {
      events.pop();
      // 直前の着席も取り消す（押し間違いをなかったことにする）
      const prev = events[events.length - 1];
      if (prev && prev.type === "seated") {
        events.pop();
        // v9: 複数席から座った場合に一緒に足した「空いた」も取り消す
        const before = events[events.length - 1];
        if (prev.batch === "sit" && before && before.type === "freed" && before.batch === "sit") events.pop();
      }
    }
    const derived = deriveSeated({ events });
    return { ...ride, events, status: "in-progress", closedAt: null, closeReason: "", ...derived };
  });
}

/**
 * v8: 日付（東京）が今日より前のまま記録中になっている乗車を自動で終了する（理由 auto）。
 * 降車の記録を忘れたまま翌日以降にアプリを開いた場合の後始末。駅は最後の出来事の駅（乗車駅は入れない）。
 */
export function autoCloseStaleRides(today = tokyoDateOf()) {
  const rides = loadRides();
  const stale = rides.filter((r) => r.status === "in-progress" && r.date && r.date < today);
  for (const r of stale) closeRide(r.id, { reason: "auto", station: lastNonBoardStation(r.events) });
  return stale.length;
}

export function deleteRide(rideId) {
  const rides = loadRides().filter((r) => r.id !== rideId);
  saveRides(rides);
  const draft = loadDraft();
  if (draft?.rideId === rideId) clearDraft();
  return rides;
}

export function clearAllLogs() {
  storage().removeItem(RIDES_KEY);
  storage().removeItem(LOG_V4_KEY);
  storage().removeItem(REPORT_KEY);
  storage().removeItem(DRAFT_KEY);
  storage().removeItem(BOARD_DRAFT_KEY);
  storage().setItem(MIGRATION_FLAG, "1");
}

export function loadDraft() {
  return readJson(DRAFT_KEY, null);
}

export function saveDraft(draft) {
  writeJson(DRAFT_KEY, { ...draft, updatedAt: nowIso() });
}

export function clearDraft() {
  storage().removeItem(DRAFT_KEY);
}

/**
 * 乗車フォームの下書き。v6: 日付と列車の下書きは「保存した日（東京）」が今日のときだけ使う。
 * 古い下書きの日付がそのまま新しい乗車に入る不具合（v5）の再発防止。
 * 号車・ドア・左右・席の下書きは日をまたいでも残す（同じ立ち位置を使うことが多いため）。
 */
export function loadBoardDraft() {
  const d = readJson(BOARD_DRAFT_KEY, null);
  if (!d || typeof d !== "object") return d;
  const today = tokyoDateOf();
  const { date, trainId, dateEdited, trainDay, ...rest } = d;
  const out = { ...rest };
  // 日付は手で直したもので、保存した日が今日のときだけ。列車はその日に選んだときだけ。
  if (dateEdited && date && tokyoDateOf(d.updatedAt || "") === today) {
    out.date = date;
    out.dateEdited = true;
  }
  if (trainDay === today && trainId) {
    out.trainId = trainId;
    out.trainDay = trainDay;
  }
  return out;
}

export function saveBoardDraft(draft) {
  writeJson(BOARD_DRAFT_KEY, { ...draft, updatedAt: nowIso() });
}

export function clearBoardDraft() {
  storage().removeItem(BOARD_DRAFT_KEY);
}

/**
 * 次に記録しやすい駅。最後のイベントの次の駅を優先し、
 * まだ駅イベントがなければ列車時刻と現在時刻（分）から推定する。
 */
export function suggestStation(ride, stops, nowMinutes) {
  const names = (stops || []).map((s) => (Array.isArray(s) ? s[0] : s));
  if (!names.length) return "町田";
  const last = [...(ride?.events || [])].reverse().find((e) => e.station && e.type !== "board" && e.type !== "close");
  if (last) {
    const i = names.indexOf(last.station);
    if (i >= 0 && i < names.length - 1) return names[i + 1];
    if (i === names.length - 1) return names[i];
    if (i < 0) {
      // unknown station; fall through to clock
    } else {
      return last.station;
    }
  }
  if (nowMinutes != null && stops && stops.length && Array.isArray(stops[0])) {
    let suggested = names[1] || names[0];
    for (const [name, time] of stops) {
      const m = parseHm(time);
      if (m != null && nowMinutes >= m) suggested = name;
    }
    if (suggested === names[0] && names[1]) return names[1];
    return suggested;
  }
  return names[1] || names[0] || "町田";
}

function parseHm(t) {
  const m = String(t || "").trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

export function tokyoMinutes(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Tokyo",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(date);
  const h = Number(parts.find((p) => p.type === "hour")?.value || 0);
  const min = Number(parts.find((p) => p.type === "minute")?.value || 0);
  return h * 60 + min;
}

export function formatEventLine(ev) {
  if (!ev) return "";
  if (ev.type === "board") {
    const code = ev.position?.code || "";
    return `乗車${ev.station ? "（" + ev.station + "）" : ""}${code ? " · " + code : ""}`;
  }
  if (ev.type === "freed") {
    const seats = seatsLabel(ev.seats);
    return `${ev.station || "駅不明"}: ${seats ? seats + "が空いた" : "席が空いた（番号なし）"}`;
  }
  if (ev.type === "seated") {
    const n = ev.seat ? `${ev.seat}番に` : "";
    return `${ev.station || "駅不明"}: ${n}着席`;
  }
  if (ev.type === "close") {
    if (ev.reason === "seated") return `着席のため自動終了${ev.station ? "（" + ev.station + "）" : ""}`;
    if (ev.reason === "auto") return `自動で終了${ev.station ? "（" + ev.station + "）" : ""}`;
    const why = ev.reason === "new-ride" ? "次の乗車のため終了" : ev.reason === "migrated" ? "移行" : "降車・終了";
    return `${why}${ev.station ? "（" + ev.station + "）" : ""}`;
  }
  return ev.station || ev.type;
}

export function formatRideSummary(ride) {
  if (!ride) return "";
  const lines = [];
  const pos = ride.position?.code || "立ち位置なし";
  const flag = ride.status === "in-progress" ? "（記録中）" : "";
  lines.push(`${ride.date || ""} ${ride.trainLabel || ride.trainId || ""} · ${pos}${flag}`.trim());
  for (const ev of ride.events || []) {
    const line = formatEventLine(ev);
    if (line) lines.push("・" + line);
    if (ev.note) lines.push("　メモ: " + ev.note);
  }
  if (ride.note) lines.push("メモ: " + ride.note);
  return lines.join("\n");
}

export function shareText(rides) {
  const list = Array.isArray(rides) ? rides : rides ? [rides] : [];
  const body = ["座れっぱなし 乗車記録", ...list.map((r) => "\n" + formatRideSummary(r))].join("\n").trim();
  const json = JSON.stringify(exportPayload(list));
  return `${body}\n\n${json}`;
}

export function exportPayload(rides = loadRides()) {
  return {
    app: APP_ID,
    version: DATA_VERSION,
    exportedAt: nowIso(),
    rides
  };
}

export function importPayload(incoming) {
  let list = [];
  if (!incoming) throw new Error("JSONの形が違います");
  if (Array.isArray(incoming)) {
    list = incoming;
  } else if (Array.isArray(incoming.rides)) {
    list = incoming.rides;
  } else if (Array.isArray(incoming.logs)) {
    list = incoming.logs.map((item) => (item?.events ? item : migrateV4Log(item)));
  } else {
    throw new Error("JSONの形が違います");
  }
  const cur = loadRides();
  const ids = new Set(cur.map((x) => x.id));
  let added = 0;
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const ride = item.events ? item : migrateV4Log(item);
    const id = ride.id || newId("imp");
    if (ids.has(id)) continue;
    cur.push({ ...(correctStaleRideDates([ride]).rides[0]), id });
    ids.add(id);
    added += 1;
  }
  saveRides(cur);
  return added;
}
