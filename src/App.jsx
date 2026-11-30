import React, { useEffect, useState } from "react";
import { PrizeFlowManager } from "./components/PrizeFlowManager";
import DrawScreen from "./components/DrawScreen";
import { DRAW_FLOWS, flowForPath } from "./logic/flows.js";

export default function App() {
  const [path, setPath] = useState(() => window.location.pathname);
  useEffect(() => {
    const update = () => setPath(window.location.pathname);
    window.addEventListener("popstate", update);
    return () => window.removeEventListener("popstate", update);
  }, []);
  const flow = flowForPath(path);
  useEffect(() => {
    document.title = flow ? `Lucky Draw — ${flow.label}` : "Lucky Draw — Chọn phần quay";
  }, [flow]);
  if (!flow) return <main className="mx-auto flex min-h-screen max-w-4xl flex-col justify-center gap-8 p-8">
    <h1 className="text-3xl font-semibold">{path.replace(/\/+$/, "") ? "Không tìm thấy phần quay" : "Chọn phần quay thưởng"}</h1>
    <div className="grid gap-6 sm:grid-cols-2">
      <a className="card block p-8 focus:outline focus:outline-2" href={DRAW_FLOWS.third.path}>
        <h2 className="text-2xl">Giải ba</h2><p className="mt-4">15 người trúng theo quota vùng/khối</p>
      </a>
      <a className="card block p-8 focus:outline focus:outline-2" href={DRAW_FLOWS.big.path}>
        <h2 className="text-2xl">Giải lớn</h2><p className="mt-4">Giải nhì → Giải nhất → Giải đặc biệt</p>
      </a>
    </div>
  </main>;
  return <PrizeFlowManager key={flow.id} flow={flow}><DrawScreen /></PrizeFlowManager>;
}
