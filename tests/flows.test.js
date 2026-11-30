import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { DRAW_FLOWS, flowForPath } from "../src/logic/flows.js";
import { PRIZES, THIRD_QUOTAS, selectDraw, validateParticipants } from "../src/logic/generatePrizeQueue.js";
import { STORAGE_KEY, initialState, transition, restoreState, currentPrize } from "../src/logic/drawState.js";
import { loadFlowState, saveFlowState, resetFlowState, splitLegacyState, encodeSession, decodeSession, SessionConflict } from "../src/logic/flowStorage.js";

const people = JSON.parse(fs.readFileSync(new URL("../src/data/participants.json", import.meta.url)));
const { third, big } = DRAW_FLOWS;
const first = () => 0;
function storage(entries = {}) {
  const map = new Map(Object.entries(entries));
  return { getItem: key => map.get(key) ?? null, setItem: (key, value) => map.set(key, String(value)), removeItem: key => map.delete(key) };
}
function fullHistory(prizes, choose = first) {
  const history = [];
  for (const prize of prizes) history.push(selectDraw(people, history, choose, prizes));
  return history;
}

test("only explicit routes enter a draw; chooser and unknown paths never select a flow", () => {
  for (const flow of [third, big]) {
    assert.equal(flowForPath(flow.path), flow);
    assert.equal(flowForPath(flow.path + "/"), flow);
    assert.equal(currentPrize(initialState(), flow.prizes), flow.prizes[0]);
  }
  for (const path of ["/", "/winner", "/Third-Prize", "/third-prize/other", "/unknown"])
    assert.equal(flowForPath(path), null);
  assert.notEqual(third.storageKey, big.storageKey);
});

test("each flow stops on its own last award and cannot advance into the other flow", () => {
  for (const flow of [third, big]) {
    let state = initialState();
    const act = action => (state = transition(state, action, people, first, flow.prizes));
    act("start");
    for (let i = 0; i < flow.prizes.length; i++) {
      assert.equal(state.phase, "spinning");
      assert.equal(currentPrize(state, flow.prizes), flow.prizes[i]);
      act("stop"); act("settled"); act("next");
      if (i < flow.prizes.length - 1 && state.phase === "award") { act("next"); act("start"); }
    }
    assert.equal(state.phase, "award");
    assert.equal(state.history.length, flow.prizes.length);
    for (const action of ["next", "start", "stop", "settled"])
      assert.equal(transition(state, action, people, first, flow.prizes), state);
  }
});

test("1000 independent route pairs preserve exact quotas, prize pools and global winner uniqueness", () => {
  let seed = 7033;
  const choose = length => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return Math.floor(seed / 2 ** 32 * length); };
  for (let i = 0; i < 1000; i++) {
    const small = fullHistory(third.prizes, choose), large = fullHistory(big.prizes, choose);
    assert.equal(new Set([...small, ...large].map(d => d.participant.number)).size, 18);
    const counts = small.reduce((a, d) => { a[d.participant.region] = (a[d.participant.region] || 0) + 1; return a; }, {});
    assert.deepEqual(counts, THIRD_QUOTAS);
    assert.equal(large[0].participant.pool, "main");
    assert.equal(large[1].participant.pool, "main");
    assert.equal(large[2].participant.pool, "special");
  }
});

test("validation checks the active flow without requiring candidates from the other part", () => {
  validateParticipants(people.filter(p => p.pool === "third"), third.prizes);
  validateParticipants(people.filter(p => p.pool !== "third"), big.prizes);
  assert.throws(() => validateParticipants(people.filter(p => p.pool !== "special"), big.prizes));
  assert.throws(() => validateParticipants(people.filter(p => p.region !== "southwest"), third.prizes));
});

test("migration splits every valid legacy phase without losing winners or pending picks", () => {
  let state = initialState();
  const snapshots = [state];
  function act(action) { state = transition(state, action, people, first); snapshots.push(state); }
  act("start");
  for (let i = 0; i < PRIZES.length; i++) {
    act("stop"); act("settled"); act("next");
    if (i < PRIZES.length - 1 && state.phase === "award") { act("next"); act("start"); }
  }
  for (const original of snapshots) {
    for (const flow of [third, big]) {
      const migrated = splitLegacyState(JSON.stringify(original), flow, people);
      assert.deepEqual(migrated.history, original.history.filter(d => flow.prizes.includes(d.prizeType)));
      if (original.pending && flow.prizes.includes(original.pending.prizeType)) assert.deepEqual(migrated.pending, original.pending);
      else assert.equal(migrated.pending, null);
      assert.ok(flow.prizes.includes(currentPrize(migrated, flow.prizes)));
      if (migrated.history.length === flow.prizes.length) assert.ok(["winner", "award"].includes(migrated.phase));
    }
  }
});

test("reset is scoped and never resurrects a legacy event on reload", () => {
  const legacy = JSON.stringify({ history: fullHistory(PRIZES), pending: null, phase: "award" });
  for (const active of [third, big]) {
    const other = active === third ? big : third;
    const store = storage({ [STORAGE_KEY]: legacy, unrelated: "keep" });
    const loaded = loadFlowState(store, active, people);
    const otherLoaded = loadFlowState(store, other, people);
    assert.equal(loaded.state.phase, "award");
    const reset = resetFlowState(store, active, loaded.raw);
    assert.deepEqual(reset.state, initialState());
    assert.deepEqual(loadFlowState(store, active, people).state, initialState());
    assert.equal(store.getItem(other.storageKey), otherLoaded.raw);
    assert.equal(store.getItem(STORAGE_KEY), legacy);
    assert.equal(store.getItem("unrelated"), "keep");
  }
});

test("stale same-flow tabs cannot overwrite or reset newer results", () => {
  const store = storage();
  const a = loadFlowState(store, third, people), b = loadFlowState(store, third, people);
  const next = transition(a.state, "start", people, first, third.prizes);
  const currentRaw = saveFlowState(store, third, next, a.raw);
  assert.throws(() => saveFlowState(store, third, next, b.raw), SessionConflict);
  assert.throws(() => resetFlowState(store, third, b.raw), SessionConflict);
  assert.equal(store.getItem(third.storageKey), currentRaw);
  // Reading a pending spin does not disturb the tab currently animating it.
  assert.equal(loadFlowState(store, third, people).raw, currentRaw);
  assert.equal(store.getItem(third.storageKey), currentRaw);
});

test("cross-flow storage updates are independent", () => {
  const store = storage();
  const a = loadFlowState(store, third, people), b = loadFlowState(store, big, people);
  saveFlowState(store, third, transition(a.state, "start", people, first, third.prizes), a.raw);
  assert.doesNotThrow(() => saveFlowState(store, big, transition(b.state, "start", people, first, big.prizes), b.raw));
});

test("corrupt or wrong-flow sessions fail closed and reset only the selected route", () => {
  for (const bad of ["{", "null", encodeSession(big, initialState()), JSON.stringify({ version: 99, flowId: "third", state: initialState() })]) {
    const store = storage({ [third.storageKey]: bad, [big.storageKey]: "keep-other" });
    assert.throws(() => loadFlowState(store, third, people));
    assert.equal(store.getItem(third.storageKey), bad);
    resetFlowState(store, third, bad);
    assert.deepEqual(loadFlowState(store, third, people).state, initialState());
    assert.equal(store.getItem(big.storageKey), "keep-other");
  }
  const bigHistory = { history: fullHistory(big.prizes), pending: null, phase: "award" };
  assert.throws(() => decodeSession(encodeSession(third, bigHistory), third, people));
  assert.throws(() => loadFlowState(storage({ [STORAGE_KEY]: "bad legacy" }), big, people));
});

test("storage failures cannot pretend a result or reset was saved", () => {
  const store = storage();
  const loaded = loadFlowState(store, big, people);
  const denied = { ...store, setItem: () => { throw new Error("denied"); } };
  assert.throws(() => resetFlowState(denied, big, loaded.raw), /denied/);
  assert.equal(store.getItem(big.storageKey), loaded.raw);
  const silent = { ...store, setItem: () => {} };
  const next = transition(loaded.state, "start", people, first, big.prizes);
  assert.throws(() => saveFlowState(silent, big, next, loaded.raw), SessionConflict);
});

test("route restore rejects out-of-sequence winners, quota overflow and invalid completed standby", () => {
  const tooManyCentral = people.filter(p => p.pool === "third" && p.region === "central").slice(0, 4)
    .map(participant => ({ prizeType: "third", participant }));
  assert.throws(() => restoreState(JSON.stringify({ history: tooManyCentral, pending: null, phase: "winner" }), people, third.prizes));
  for (const flow of [third, big]) {
    assert.throws(() => restoreState(JSON.stringify({ history: fullHistory(flow.prizes), pending: null, phase: "standby" }), people, flow.prizes));
    assert.throws(() => restoreState(JSON.stringify({ history: [], pending: null, phase: "spinning" }), people, flow.prizes));
  }
});
