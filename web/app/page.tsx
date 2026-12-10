"use client";

import {
  BookOpen, ClipboardCheck, Crosshair, Database, Inbox, LayoutDashboard, LifeBuoy, LogOut, Network, Scale, ShieldAlert,
  Search, ShieldCheck, UserCog, WifiOff,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { Claim, Ctx, Decision, Note, Page } from "./ctx";
import type { Attacks, AttackScenario, Card, Compare, Incident, Labels, Live, Policy, Role, Runbook, Sources } from "./lib";
import { hm, planFor, priorityOf, useLive, useStatic, useStored } from "./lib";
import AttackConsole from "./views/attack";
import CompareView from "./views/compare";
import Gate from "./views/gate";
import Incidents from "./views/incidents";
import LabelsView from "./views/labels";
import Model from "./views/model";
import NetworkView from "./views/network";
import Overview from "./views/overview";
import Palette from "./views/palette";
import DeviceDrawer from "./views/device";
import PolicyView from "./views/policy";
import RunbookView from "./views/runbook";

type Nav = [Page, string, typeof LayoutDashboard];
const COMMON: Nav[] = [
  ["overview", "Tổng quan", LayoutDashboard], ["network", "Mạng và nguồn dữ liệu", Network],
  ["attack", "Diễn tập tấn công", Crosshair], ["compare", "Đánh giá mô hình", Scale], ["labels", "Nhãn và tri thức", BookOpen],
];
const RUNBOOK: Nav = ["runbook", "Khi hệ thống gián đoạn", LifeBuoy];
// Mỗi vai trò một bộ trang: L1 làm hàng đợi của mình, L2 duyệt và rà soát, chỉnh cấu hình.
const NAV: Record<"analyst" | "lead", Nav[]> = {
  analyst: [["l1", "Hàng đợi L1", Inbox], ...COMMON, RUNBOOK],
  lead: [["l2", "Bàn trưởng ca", ClipboardCheck], ["incidents", "Tất cả sự cố", ShieldAlert], ...COMMON,
    ["policy", "Phân quyền và cấu hình", UserCog], ["model", "Dữ liệu và mô hình", Database], RUNBOOK],
};

export default function App() {
  const [role, setRole, roleReady] = useStored<Role | null>("ca-truc", null);
  const [page, setPage] = useState<Page>("overview");
  const [selected, setSelected] = useState<string | null>(null);
  const { live, error, offline } = useLive();
  const labels = useStatic<Labels>("labels").data;
  const policy = useStatic<Policy>("policy").data;
  const sources = useStatic<Sources>("sources").data;
  const card = useStatic<Card>("card").data;
  const attacks = useStatic<Attacks>("attacks").data;
  const compare = useStatic<Compare>("compare").data;
  const runbook = useStatic<Runbook>("runbook").data;
  const [decisions, setDecisions] = useStored<Record<string, Decision>>("quyet-dinh", {});
  const [injected, setInjected] = useStored<Incident[]>("dien-tap", []);
  const [claims, setClaims] = useStored<Record<string, Claim>>("nhan-xu-ly", {});
  const [notes, setNotes] = useStored<Record<string, Note[]>>("ghi-chu", {});
  const [now, setNow] = useState(() => Date.now() / 1000);
  const [palette, setPalette] = useState(false);
  const [device, setDevice] = useState<string | null>(null);
  const nav = role === "lead" ? NAV.lead : NAV.analyst;
  const home: Page = role === "lead" ? "l2" : "l1";

  useEffect(() => {
    const read = () => { const h = location.hash.slice(1) as Page; if (h) setPage(h); };
    read(); window.addEventListener("hashchange", read);
    const id = setInterval(() => setNow(Date.now() / 1000), 15000);
    // Lưu trang và dữ liệu lần gần nhất để vẫn mở được sổ tay và số liệu cũ khi máy chủ không trả lời (public/sw.js).
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    return () => { window.removeEventListener("hashchange", read); clearInterval(id); };
  }, []);
  // Trang không thuộc vai trò hiện tại thì về trang chính của vai trò.
  useEffect(() => { if (role && !nav.some(([k]) => k === page)) setPage(home); }, [role, page, nav, home]);

  const devices = useMemo(() => sources?.devices ?? card?.devices ?? [], [sources, card]);
  const byIp = useMemo(() => Object.fromEntries(devices.map((d) => [d.ip, d])), [devices]);
  const incidents = useMemo(() => [...injected, ...(live?.incidents ?? [])], [injected, live]);
  // Sự cố diễn tập do người dùng phát động được cộng vào luồng phát lại để hiện trên biểu đồ và sơ đồ mạng.
  const livePlus: Live | null = useMemo(() => {
    if (!live) return null;
    if (!injected.length) return live;
    const a = injected.reduce((n, i) => n + i.alerts, 0), f = injected.reduce((n, i) => n + i.flows, 0);
    const series = live.series.map((p, k) => (k === live.series.length - 1 ? { ...p, flows: p.flows + f, alerts: p.alerts + a } : p));
    return { ...live, series, summary: { ...live.summary, flows_60m: live.summary.flows_60m + f, alerts_60m: live.summary.alerts_60m + a } };
  }, [live, injected]);

  if (!roleReady) return null;
  if (!role || role === "system" || role === "ai") return <Gate policy={policy} onPick={(r) => { setRole(r); setPage(r === "lead" ? "l2" : "l1"); location.hash = r === "lead" ? "l2" : "l1"; }} />;

  const roleOf = (ip: string) => byIp[ip]?.role;
  const ctx: Ctx = {
    incidents, labels, policy, sources, card, attacks, compare, runbook, role, decisions, selected, setSelected, now,
    offline, simCount: injected.length,
    decide: (id, d) => {
      const next = { ...decisions };
      if (d) next[id] = { decision: d, by: role, at: Date.now() / 1000 }; else delete next[id];
      setDecisions(next);
    },
    launch: (s: AttackScenario, dstIp, srcIp) => {
      const t = Date.now() / 1000;
      const inc: Incident = { ...s.incident, id: `sim-${Date.now()}`, src: srcIp, dst: dstIp, opened: t, last: t,
        status: "open", campaign: null, sim: true };
      setInjected([inc, ...injected].slice(0, 12));
      setSelected(inc.id); setPage(home); location.hash = home;
    },
    clearSim: () => setInjected([]),
    roleOf,
    nameOf: (ip) => byIp[ip]?.device_name ?? "ngoài danh mục",
    famName: (f) => labels?.families[f]?.name ?? f,
    prio: (i) => (policy ? priorityOf(policy, i, roleOf) : null),
    stateOf: (i) => {
      const d = decisions[i.id];
      const by = d ? policy?.roles[d.by].name : undefined;
      if (d?.decision === "escalated") return { text: `L1 chuyển lên lúc ${hm(d.at)}, chờ L2`, pending: true, by, owner: "l2" };
      if (d) {
        const txt = { approved: "Đã duyệt", rejected: "Đã từ chối", false_positive: "Báo nhầm, đã xác minh" }[d.decision];
        return { text: `${txt} lúc ${hm(d.at)}`, pending: false, by, owner: "none" };
      }
      if (!policy) return { text: "", pending: false, owner: "none" };
      const pl = planFor(policy, i.level, byIp[i.dst]?.role);
      const toLead = policy.escalate_to_lead.includes(i.level) || pl.approverRole === "lead";
      if (!pl.approverRole) return { text: "Hệ thống tự xử lý", pending: false, owner: "none" };
      if (i.status === "closed") return { text: "Đã đóng, không ai duyệt", pending: false, owner: "none" };
      if (pl.ai === "act_on_timeout" && now - i.opened > policy.ai.timeout_min * 60)
        return { text: `AI đã ${pl.actionName.toLowerCase()} ${pl.ttl} phút, chờ L2 rà soát`, pending: false, by: "Trợ lý AI", owner: "l2" };
      return { text: `Chờ ${pl.approverRole === "lead" ? "L2" : "L1"} duyệt`, pending: true, owner: toLead ? "l2" : "l1" };
    },
    claims, notes, grouping: live?.grouping ?? null, device, setDevice,
    claim: (ids, on) => {
      const next = { ...claims };
      for (const id of ids) { if (on) next[id] = { by: role, at: Date.now() / 1000 }; else delete next[id]; }
      setClaims(next);
    },
    addNote: (id, text) => setNotes({ ...notes, [id]: [...(notes[id] ?? []), { by: role, at: Date.now() / 1000, text }] }),
    // tầng 3 là hành vi mới: họ gần nhất (có khi là lớp bình thường) chỉ để tham khảo, không dùng làm tên sự cố
    title: (i) => (i.tier === 3 || i.family === "benign" ? "Hành vi mới chưa rõ họ" : labels?.families[i.family]?.name ?? i.family),
    go: (p, inc) => { setPage(p); location.hash = p; if (inc) setSelected(inc); },
    goIncident: (id) => { setSelected(id); setPage(home); location.hash = home; },
  };
  const mine = ctx.incidents.filter((i) => { const s = ctx.stateOf(i); return s.pending && s.owner === (role === "lead" ? "l2" : "l1"); }).length;
  const stale = live ? now - live.updated > 180 : false;

  return (
    <div className="app">
      <aside className="side">
        <div className="brand"><span className="mark"><ShieldCheck size={18} aria-hidden="true" /></span>
          <div><strong>IIoT SOC</strong><small>HC-CLOSR · DataSense 2025</small></div></div>
        <nav aria-label="Trang">
          {nav.map(([k, label, Icon]) => (
            <a key={k} href={`#${k}`} aria-current={page === k ? "page" : undefined} onClick={() => setPage(k)}>
              <Icon size={16} aria-hidden="true" /><span>{label}</span>
              {k === home && mine > 0 && <b>{mine}</b>}
            </a>
          ))}
        </nav>
        <p className="side-note">Đồ án Project 3, HUST 20261. Luồng là phát lại có tính sẵn trên flow thật của DataSense; mọi hành động chỉ là mô phỏng.</p>
      </aside>
      <div className="main">
        <header className="top">
          <div className="status">
            <span className={stale || error || offline ? "dot off" : "dot"} aria-hidden="true" />
            {offline ? "Mất kết nối máy chủ, đang xem bản lưu" : error ? error : live ? `Đang phát lại · cập nhật ${hm(live.updated)}` : "Đang tải..."}
          </div>
          <button className="kbtn" onClick={() => setPalette(true)}><Search size={14} aria-hidden="true" />Tìm sự cố, IP, thiết bị<kbd>Ctrl K</kbd></button>
          <div className="role">
            <span className="who">{policy?.roles[role].name ?? role}</span>
            <button onClick={() => { setRole(null); location.hash = ""; }}><LogOut size={14} aria-hidden="true" /> Đổi ca</button>
          </div>
        </header>
        <main className="content">
          {(offline || stale) && (
            <div className="banner" role="status">
              <WifiOff size={16} aria-hidden="true" />
              <span>{offline ? "Không kết nối được máy chủ giám sát. Số liệu dưới đây là bản lưu lần trước, không phải trạng thái hiện tại."
                : "Luồng giám sát không cập nhật quá 3 phút."} Cảnh báo từ M3 vẫn gửi qua Telegram; xử lý theo sổ tay.</span>
              <button onClick={() => ctx.go("runbook")}>Mở sổ tay</button>
            </div>
          )}
          {page === "l1" && <Incidents ctx={ctx} scope="l1" />}
          {page === "l2" && <Incidents ctx={ctx} scope="l2" />}
          {page === "incidents" && <Incidents ctx={ctx} scope="all" />}
          {page === "overview" && <Overview ctx={ctx} live={livePlus} />}
          {page === "network" && <NetworkView ctx={ctx} />}
          {page === "attack" && <AttackConsole ctx={ctx} />}
          {page === "compare" && <CompareView ctx={ctx} live={livePlus} />}
          {page === "labels" && <LabelsView ctx={ctx} />}
          {page === "policy" && <PolicyView ctx={ctx} />}
          {page === "model" && <Model card={card} />}
          {page === "runbook" && <RunbookView ctx={ctx} />}
        </main>
        <Palette ctx={ctx} pages={nav.map(([k, l]) => [k, l])} open={palette} setOpen={setPalette} />
        <DeviceDrawer ctx={ctx} />
      </div>
    </div>
  );
}
