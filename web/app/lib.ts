"use client";

import { useCallback, useEffect, useState } from "react";

// ---------- kiểu dữ liệu (sinh bởi scripts/precompute_live.py, build_sources.py, check_labels.py) ----------
export type Evidence = {
  sport: number; dport: number; proto: number; t0: number; t1: number; file: string; score: number;
  feat: Record<string, number>; top: { name: string; value: number; median: number; z: number }[];
};
export type Incident = {
  id: string; src: string; dst: string; opened: number; last: number; flows: number; alerts: number;
  status: "open" | "closed"; truth: Record<string, number>; campaign: number | null; family: string;
  tier: number; tactic: string; L: number; I: number; R: number; level: Level; action: string; reversible: boolean;
  mode: string; d3fend_now: string[]; d3fend_later: string[]; evidence?: Evidence[]; files?: string[]; sim?: boolean;
};
export type Verdict = { alerts: number; flows: number; labels?: [string, number][]; tiers?: Record<string, number>;
  level: Level | null; opens: boolean };
export type AttackScenario = {
  family: string; known: boolean; file: string; src_ip: string; dst_ip: string;
  incident: Omit<Incident, "id" | "src" | "dst" | "opened" | "last" | "status" | "campaign">;
  compare?: Partial<Record<"xgboost" | "closr" | "hc_closr", Verdict>>;
};
export type Attacks = { generated: string; heldout: string; note: string; scenarios: AttackScenario[]; skipped: string[] };
export type Level = "M0" | "M1" | "M2" | "M3" | "M4";
export type Point = { t: number; flows: number; alerts: number };
export type Summary = {
  flows_60m: number; alerts_60m: number; open: number; incidents_24h: number; false_24h: number;
  campaigns_done: number; campaigns_found: number; ttd_median: number | null;
};
export type Grouping = { window: number; min_alerts: number; min_rate: number; min_alerts_new?: number | null };
export type Live = { updated: number; summary: Summary; series: Point[]; incidents: Incident[]; grouping?: Grouping };
export type Device = { ip: string; mac?: string; device_name: string; role: string; type: string };
export type SourceFile = {
  file: string; category: string; attack: string; family: string | null; targets: string[]; start: number; end: number;
  flows: number; attack_flows: number; benign_flows: number; dropped: number;
};
export type Sources = { dataset: string; capture: string; devices: Device[]; files: SourceFile[]; unread: number };
export type AiNote = {
  summary: string; check: string[]; recommend: { d3fend: string; why: string }[]; cites: string[]; dropped: number;
  model: string; retrieved: string[]; attack_version: string;
};
export type Family = {
  name: string; tactic: string; techniques: string[]; variants: string[]; behavior: string; labeling: string; note?: string;
  attack: { id: string; name?: string; url?: string; tactics?: string[]; modified?: string; revoked?: boolean }[];
  d3fend: Record<string, Record<string, [string, string][]>>;
  stats: { flows: number; files: number; median_packets: number; median_bytes: number; median_duration_ms: number;
    top_dst_ports: number[]; protocols: Record<string, number> } | null;
  ai: AiNote | null;
};
export type Labels = { attack_version: string; checked: string; dataset: string; families: Record<string, Family>; report: string };
export type Role = "system" | "ai" | "analyst" | "lead";
export type Priority = {
  asset: Record<string, number>; matrix: Record<Level, [number, number, number]>; not_inventory: string[];
  raise_tier2: boolean; lower_multicast: boolean; sla_min: Record<string, number>;
};
export type Policy = {
  roles: Record<Role, { name: string }>;
  duties: Record<"analyst" | "lead", string[]>; escalate_to_lead: Level[]; priority: Priority;
  levels: Record<Level, { action: string; ttl: number | null; executor: Role; approver: Role | null; ai: "suggest" | "act_on_timeout" }>;
  actions: Record<string, { name: string; reversible: boolean; desc: string }>;
  ai: { timeout_min: number; forbidden_actions: string[]; protected_roles: string[]; must_cite: boolean };
};
export type Card = {
  version: string;
  dataset: { name: string; url: string; paper: string; captured: [string, string]; devices: number; attackers: number;
    flows: number; classes: Record<string, number>; extractor: string };
  relabel: { rules: string[]; table: { category: string; files: number; flows: number; attack: number; benign: number; dropped: number }[] };
  model: { name: string; heldout: string; trained: string; split?: string; classes: string[]; n_features: number; features: string[];
    metrics: Record<string, number | null>; threshold: { quantile: number; value: number; meaning: string };
    tactics: Record<string, string> };
  devices: Device[];
};

// ---------- tải dữ liệu ----------
export function useStatic<T>(name: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    fetch(`/live/${name}.json`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`Không tải được ${name} (${r.status}).`))))
      .then(setData).catch((e) => setError(e.message));
  }, [name]);
  return { data, error };
}

/** Luồng giám sát. offline: máy chủ không trả lời, dữ liệu đang hiển thị là bản service worker lưu lần trước. */
export function useLive(pollMs = 15000) {
  const [live, setLive] = useState<Live | null>(null);
  const [error, setError] = useState("");
  const [offline, setOffline] = useState(false);
  const poll = useCallback(async () => {
    try {
      const r = await fetch("/api/live", { cache: "no-store" });
      if (!r.ok) throw new Error(`Máy chủ trả lỗi ${r.status}.`);
      setOffline(r.headers.get("x-offline") === "1");
      setLive(await r.json()); setError("");
    } catch (e) { setOffline(true); setError((e as Error).message); }
  }, []);
  useEffect(() => { poll(); const id = setInterval(poll, pollMs); return () => clearInterval(id); }, [poll, pollMs]);
  return { live, error, offline };
}

/** Giá trị lưu ở trình duyệt (vai trò đang dùng, quyết định đã ghi). Bọc try/catch vì có thể bị chặn. */
export function useStored<T>(key: string, init: T): [T, (v: T) => void, boolean] {
  const [v, setV] = useState<T>(init);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    try { const s = localStorage.getItem(key); if (s) setV(JSON.parse(s)); } catch { /* bỏ qua */ }
    setReady(true);
  }, [key]);
  const set = (x: T) => { setV(x); try { localStorage.setItem(key, JSON.stringify(x)); } catch { /* bỏ qua */ } };
  return [v, set, ready];
}

// ---------- phân quyền: cùng quy tắc với src/policy.py ----------
export type Plan = {
  action: string; actionName: string; actionDesc: string; ttl: number | null; reversible: boolean;
  executor: string; approver: string | null; approverRole: Role | null; ai: "suggest" | "act_on_timeout"; aiText: string;
};
export function planFor(p: Policy, level: Level, targetRole?: string): Plan {
  const lv = p.levels[level];
  const act = p.actions[lv.action];
  const protectedTarget = !!targetRole && p.ai.protected_roles.includes(targetRole);
  const ai = p.ai.forbidden_actions.includes(lv.action) || protectedTarget ? "suggest" : lv.ai;
  let aiText = ai === "suggest" ? "Chỉ đề xuất" : `Được tự thực hiện nếu sau ${p.ai.timeout_min} phút chưa ai duyệt`;
  if (protectedTarget && lv.ai !== "suggest") aiText += " (máy đích là hạ tầng nên chỉ đề xuất)";
  return {
    action: lv.action, actionName: act.name, actionDesc: act.desc, ttl: lv.ttl, reversible: act.reversible,
    executor: p.roles[lv.executor].name, approver: lv.approver ? p.roles[lv.approver].name : null,
    approverRole: lv.approver, ai, aiText,
  };
}
const RANK: Record<Role, number> = { system: 0, ai: 0, analyst: 1, lead: 2 };
export function canDecide(p: Policy, level: Level, actor: Role): [boolean, string] {
  const lv = p.levels[level];
  const need = lv.approver ?? lv.executor;
  if (need === "system") return [false, "Mức này do hệ thống tự xử lý theo luật"];
  return RANK[actor] >= RANK[need] ? [true, ""] : [false, `Cần ${p.roles[need].name} duyệt`];
}

// ---------- gộp sự cố thành cạnh của sơ đồ mạng ----------
export const LRANK: Record<Level, number> = { M0: 0, M1: 1, M2: 2, M3: 3, M4: 4 };
export type Edge = { key: string; src: string; dst: string; level: Level; count: number; ids: string[]; rep: string; sim: boolean };
/** Mỗi cặp nguồn, đích đang có sự cố mở là một cạnh; giữ mức cao nhất và sự cố tiêu biểu (mức cao nhất) của cặp. */
export function buildEdges(incidents: Incident[]): Edge[] {
  const m = new Map<string, Edge>();
  for (const i of incidents) {
    if (i.status !== "open") continue;
    const e = m.get(`${i.src}>${i.dst}`);
    if (!e) m.set(`${i.src}>${i.dst}`, { key: `${i.src}>${i.dst}`, src: i.src, dst: i.dst, level: i.level, count: 1, ids: [i.id], rep: i.id, sim: !!i.sim });
    else {
      e.count++; e.ids.push(i.id); e.sim = e.sim || !!i.sim;
      if (LRANK[i.level] > LRANK[e.level]) { e.level = i.level; e.rep = i.id; }
    }
  }
  return [...m.values()].sort((a, b) => LRANK[a.level] - LRANK[b.level]);   // mức cao vẽ sau, nằm trên
}

// ---------- thứ tự ưu tiên: cùng quy tắc với src/policy.py (priority) ----------
export type Prio = { p: number; why: string[]; sla: number; due: number };
const isGroup = (ip: string) => /^(224|239|255)\./.test(ip) || ip.endsWith(".255");
export function priorityOf(pol: Policy, i: Incident, roleOf: (ip: string) => string | undefined): Prio {
  const q = pol.priority;
  const dr = roleOf(i.dst), sr = roleOf(i.src);
  const c = q.asset[dr ?? ""] ?? q.asset.default;
  let p = q.matrix[i.level][c - 1];
  const why = [`${i.level}, máy đích mức quan trọng ${c}`];
  if (!sr || q.not_inventory.includes(sr)) { p -= 1; why.push("nguồn ngoài danh mục tài sản"); }
  if (q.raise_tier2 && i.tier === 2) { p -= 1; why.push("chiến thuật khớp ở cả hai mức"); }
  if (q.lower_multicast && isGroup(i.dst)) { p += 1; why.push("đích là địa chỉ nhóm"); }
  p = Math.min(4, Math.max(1, p));
  const sla = q.sla_min[String(p)];
  return { p, why, sla, due: i.opened + sla * 60 };
}
/** Sắp xếp hàng đợi: bậc ưu tiên, R cao, nhiều cảnh báo, mở sớm. */
export function byPriority(pol: Policy, roleOf: (ip: string) => string | undefined) {
  return (a: Incident, b: Incident) => {
    const pa = priorityOf(pol, a, roleOf).p, pb = priorityOf(pol, b, roleOf).p;
    return pa - pb || b.R - a.R || b.alerts - a.alerts || a.opened - b.opened;
  };
}
export const left = (due: number, now: number) => {
  const m = Math.round((due - now) / 60);
  return m >= 0 ? `còn ${m} phút` : `quá hạn ${-m} phút`;
};

// ---------- so sánh mô hình (scripts/build_compare.py) ----------
export type Row = { model: string; name: string; auroc: number; tpr: number; fpr: number; sd_auroc?: number; sd_tpr?: number; n: number };
export type Compare = {
  generated: string; note: string;
  indomain: { title: string; rows: Row[]; wins?: { vs: string; metric: string; win: number; loss: number; p: number }[] };
  indomain_edge?: { title: string; rows: Row[]; wins?: { vs: string; metric: string; win: number; loss: number; p: number }[] };
  cross: { title: string; target: string; zero: Row[]; cal: Row[]; families?: { family: string; seen: boolean; hc: number; xgb: number; closr: number }[] }[];
  ablation?: { step: string; model: string; ds: [number, number] | null; cross: [number, number] | null; cross_cal: [number, number] | null }[];
};
export type Runbook = { updated: string; sections: { id: string; title: string; who: string; steps: string[]; cmds?: string[] }[] };

// ---------- định dạng ----------
export const nf = (x: number) => x.toLocaleString("vi-VN");
export const num = (x: number, d = 3) => x.toFixed(d).replace(".", ",");
export const pct = (x: number | null | undefined) => (x === null || x === undefined ? "–" : `${(100 * x).toFixed(1).replace(".", ",")}%`);
export const hm = (t: number) => new Date(t * 1000).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
export const utc = (ms: number) => new Date(ms).toISOString().replace("T", " ").slice(0, 19);
export const big = (x: number) => (Math.abs(x) >= 1000 ? Math.round(x).toLocaleString("vi-VN") : num(x, Number.isInteger(x) ? 0 : 2));
export const ago = (t: number, now: number) => {
  const m = Math.max(0, Math.round((now - t) / 60));
  return m < 1 ? "vừa xong" : m < 60 ? `${m} phút trước` : m < 1440 ? `${Math.floor(m / 60)} giờ trước` : `${Math.floor(m / 1440)} ngày trước`;
};
export const PROTO: Record<number, string> = { 1: "ICMP", 6: "TCP", 17: "UDP" };
export const TACTIC: Record<string, string> = {
  impact: "Impact", credential_access: "Credential Access", initial_access: "Initial Access", discovery: "Discovery",
  command_and_control: "Command and Control",
  unknown: "Chưa xác định", benign: "Bình thường",
};
export const TIER: Record<number, string> = { 1: "Tấn công đã biết", 2: "Biến thể của chiến thuật đã biết", 3: "Hành vi hoàn toàn mới" };
export const attackUrl = (t: string) => `https://attack.mitre.org/techniques/${t.replace(".", "/")}/`;
export const d3fendByName = (m: string) =>
  /tự đề xuất|có thời hạn|bằng chứng/.test(m) ? null : `https://d3fend.mitre.org/technique/d3f:${m.replace(/[^A-Za-z]/g, "")}/`;
