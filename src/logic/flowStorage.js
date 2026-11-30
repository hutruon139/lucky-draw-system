import { STORAGE_KEY as LEGACY_KEY, initialState, restoreState } from "./drawState.js";
import { PRIZES } from "./generatePrizeQueue.js";

export class SessionConflict extends Error {
  constructor() {
    super("Phần quay này đã thay đổi ở tab khác. Tải lại trang để dùng kết quả mới nhất.");
    this.name = "SessionConflict";
  }
}

export function encodeSession(flow, state) {
  return JSON.stringify({ version: 1, flowId: flow.id, state });
}

export function decodeSession(raw, flow, participants) {
  const saved = JSON.parse(raw);
  if (!saved || saved.version !== 1 || saved.flowId !== flow.id || !saved.state)
    throw new Error("Phiên đã lưu không thuộc phần quay này hoặc không hợp lệ.");
  return restoreState(JSON.stringify(saved.state), participants, flow.prizes);
}

// Split a valid combined v3 event without changing or deleting the original snapshot.
export function splitLegacyState(legacyRaw, flow, participants) {
  const legacy = restoreState(legacyRaw, participants);
  const history = legacy.history.filter(draw => flow.prizes.includes(draw.prizeType));
  const pending = legacy.pending && flow.prizes.includes(legacy.pending.prizeType) ? legacy.pending : null;
  const activePrize = legacy.pending?.prizeType || (legacy.phase === "standby"
    ? PRIZES[legacy.history.length] : legacy.history.at(-1)?.prizeType);
  const phase = flow.prizes.includes(activePrize) ? legacy.phase
    : history.length === flow.prizes.length ? "award" : "standby";
  return restoreState(JSON.stringify({ history, pending, phase }), participants, flow.prizes);
}

export function saveFlowState(storage, flow, state, expectedRaw) {
  if (storage.getItem(flow.storageKey) !== expectedRaw) throw new SessionConflict();
  const raw = encodeSession(flow, state);
  storage.setItem(flow.storageKey, raw);
  if (storage.getItem(flow.storageKey) !== raw) throw new SessionConflict();
  return raw;
}

export function loadFlowState(storage, flow, participants) {
  const raw = storage.getItem(flow.storageKey);
  const legacyRaw = raw === null ? storage.getItem(LEGACY_KEY) : null;
  const state = raw !== null ? decodeSession(raw, flow, participants)
    : legacyRaw !== null ? splitLegacyState(legacyRaw, flow, participants) : initialState();
  // Persist even an empty session: resetting or reloading must never re-import v3 results.
  // Existing reads are side-effect free, including restoration from a pending animation.
  return { state, raw: raw !== null ? raw : saveFlowState(storage, flow, state, raw) };
}

export function resetFlowState(storage, flow, expectedRaw) {
  const state = initialState();
  return { state, raw: saveFlowState(storage, flow, state, expectedRaw) };
}
