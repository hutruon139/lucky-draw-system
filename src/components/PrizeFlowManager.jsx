import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import participants from "../data/participants.json";
import { validateParticipants } from "../logic/generatePrizeQueue.js";
import { currentPrize, initialState, transition } from "../logic/drawState.js";
import { hasResults, isResetKey } from "../logic/reset.js";
import { loadFlowState, resetFlowState, saveFlowState, SessionConflict } from "../logic/flowStorage.js";

const PrizeContext = createContext(null);
export function PrizeFlowManager({ flow, children }) {
  const [session, setSession] = useState(() => {
    let raw = null;
    try {
      raw = localStorage.getItem(flow.storageKey);
      validateParticipants(participants, flow.prizes);
      return loadFlowState(localStorage, flow, participants);
    } catch (error) {
      return { state: initialState(), raw, error: { message: error.message, canReset: !(error instanceof SessionConflict) } };
    }
  });
  const [failure, setFailure] = useState(null);
  const latest = useRef(session);
  const frozen = useRef(false);
  const report = useCallback(error => {
    frozen.current = true;
    setFailure({ message: error.message, canReset: !(error instanceof SessionConflict) });
  }, []);
  const act = useCallback(action => {
    if (frozen.current || latest.current.error) return null;
    try {
      const next = transition(latest.current.state, action, participants, undefined, flow.prizes);
      if (next === latest.current.state) return null;
      const raw = saveFlowState(localStorage, flow, next, latest.current.raw);
      const updated = { state: next, raw };
      latest.current = updated;
      setSession(updated);
      return next;
    } catch (error) { report(error); return null; }
  }, [flow, report]);

  const reset = useCallback(() => {
    const problem = failure || latest.current.error;
    if (problem && !problem.canReset) return;
    if (!problem && !hasResults(latest.current.state)) return;
    const message = problem
      ? `${flow.label} đang lỗi: ${problem.message}\n\nBắt đầu lại phần ${flow.label} từ ${flow.firstPrizeLabel}? Kết quả phần còn lại được giữ nguyên.`
      : `Xóa ${latest.current.state.history.length} kết quả của phần ${flow.label} và bắt đầu lại từ ${flow.firstPrizeLabel}? Không thể hoàn tác. Kết quả phần còn lại được giữ nguyên.`;
    if (!window.confirm(message)) return;
    try {
      validateParticipants(participants, flow.prizes);
      const updated = resetFlowState(localStorage, flow, latest.current.raw);
      latest.current = updated;
      frozen.current = false;
      setFailure(null);
      setSession(updated);
    } catch (error) { report(error); }
  }, [failure, flow, report]);

  useEffect(() => {
    const onKey = event => {
      if (!isResetKey(event)) return;
      event.preventDefault();
      reset();
    };
    const onStorage = event => {
      if (event.key !== null && event.key !== flow.storageKey) return;
      try {
        if (localStorage.getItem(flow.storageKey) !== latest.current.raw) report(new SessionConflict());
      } catch (error) { report(error); }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("storage", onStorage);
    };
  }, [reset, flow, report]);
  const issue = failure || session.error;
  return <PrizeContext.Provider value={{ state: session.state, flow, act }}>
    {issue ? <main role="alert" className="card m-8 p-6 text-xl">
      <p>{flow.label}: {issue.message}</p>
      {issue.canReset && <p className="mt-4">Nhấn phím R để bắt đầu lại phần {flow.label}.</p>}
      <button type="button" className="mt-6 rounded border px-5 py-3" onClick={() => window.location.reload()}>Tải lại trang</button>
    </main> : children}
  </PrizeContext.Provider>;
}
export function usePrizeFlow() {
  const context = useContext(PrizeContext);
  if (!context) throw new Error("Thiếu PrizeFlowManager");
  const { state, flow, act } = context;
  return {
    flow,
    phase: state.phase,
    prize: currentPrize(state, flow.prizes),
    pending: state.pending,
    lastPrize: state.history.at(-1) || null,
    start: () => act("start"), stop: () => act("stop"),
    settled: () => act("settled"), next: () => act("next"),
  };
}
