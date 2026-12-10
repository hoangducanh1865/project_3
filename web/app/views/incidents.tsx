"use client";

import { ArrowDown, ArrowUp, ArrowUpRight, Bot, CheckCircle2, Download, FileSearch, Hand, MessageSquare, Network, Search,
  Printer, ShieldQuestion, XCircle } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { Ctx } from "../ctx";
import type { Incident, Level } from "../lib";
import { ago, attackUrl, big, byPriority, canDecide, d3fendByName, hm, left, LRANK, num, planFor, PROTO, TACTIC, TIER, utc } from "../lib";
import { Chip, Drawer, Ext, KV, LevelBadge, Panel, PrioBadge, Segmented } from "../ui";

type Scope = "l1" | "l2" | "all";
const TABS: Record<Scope, [string, string][]> = {
  l1: [["todo", "Cần xử lý"], ["mine", "Tôi đã nhận"], ["l2", "Thuộc L2"], ["done", "Đã xử lý"]],
  l2: [["approve", "Chờ L2 duyệt"], ["ai", "AI đã tự làm"], ["overdue", "L1 quá hạn"], ["done", "Đã xử lý"]],
  all: [["open", "Đang mở"], ["pending", "Chờ duyệt"], ["all", "Tất cả"]],
};
const HEAD: Record<Scope, [string, string]> = {
  l1: ["Hàng đợi L1", "Sự cố mức M2, M3 do chuyên viên trực duyệt, xếp theo ưu tiên P1 đến P4. M4 và sự cố đã chuyển lên thuộc trưởng ca."],
  l2: ["Bàn trưởng ca", "Duyệt M4 và sự cố L1 chuyển lên, rà soát hành động AI tự làm khi hết giờ chờ, theo dõi sự cố L1 quá hạn."],
  all: ["Tất cả sự cố", ""],
};
const RANGES: [string, string, number][] = [["1h", "1 giờ", 3600], ["6h", "6 giờ", 6 * 3600], ["24h", "24 giờ", 86400], ["all", "Mọi lúc", Infinity]];
type SortKey = "prio" | "level" | "opened" | "alerts";

export default function Incidents({ ctx, scope }: { ctx: Ctx; scope: Scope }) {
  const [tab, setTab] = useState(TABS[scope][0][0]);
  const [q, setQ] = useState("");
  const [levels, setLevels] = useState<Level[]>([]);
  const [tactic, setTactic] = useState("");
  const [range, setRange] = useState("all");
  const [sort, setSort] = useState<[SortKey, 1 | -1]>(scope === "all" ? ["opened", -1] : ["prio", 1]);
  const [picked, setPicked] = useState<string[]>([]);
  useEffect(() => { setTab(TABS[scope][0][0]); setSort(scope === "all" ? ["opened", -1] : ["prio", 1]); setPicked([]); }, [scope]);
  const inTab = useMemo(() => (t: string, i: Incident) => {
    const st = ctx.stateOf(i), d = ctx.decisions[i.id], pr = ctx.prio(i);
    switch (t) {
      case "todo": return st.pending && st.owner === "l1";
      case "mine": return st.pending && ctx.claims[i.id]?.by === ctx.role;
      case "l2": return st.owner === "l2";
      case "done": return !!d && d.decision !== "escalated";
      case "approve": return st.pending && st.owner === "l2";
      case "ai": return st.by === "Trợ lý AI" && !d;
      case "overdue": return st.pending && st.owner === "l1" && !!pr && pr.due < ctx.now;
      case "open": return i.status === "open";
      case "pending": return st.pending;
      default: return true;
    }
  }, [ctx]);
  const span = RANGES.find(([k]) => k === range)![2];
  const tactics = useMemo(() => [...new Set(ctx.incidents.map((i) => i.tactic))].sort(), [ctx.incidents]);
  const list = useMemo(() => {
    const l = ctx.incidents.filter((i) => {
      if (!inTab(tab, i)) return false;
      if (levels.length && !levels.includes(i.level)) return false;
      if (tactic && i.tactic !== tactic) return false;
      if (ctx.now - i.opened > span) return false;
      const text = `${i.src} ${i.dst} ${ctx.nameOf(i.src)} ${ctx.nameOf(i.dst)} ${ctx.title(i)} ${i.level}`.toLowerCase();
      return !q || text.includes(q.toLowerCase());
    });
    const [k, dir] = sort;
    const prio = ctx.policy ? byPriority(ctx.policy, ctx.roleOf) : () => 0;
    const cmp: Record<SortKey, (a: Incident, b: Incident) => number> = {
      prio, level: (a, b) => LRANK[b.level] - LRANK[a.level] || b.R - a.R,
      opened: (a, b) => a.opened - b.opened, alerts: (a, b) => a.alerts - b.alerts,
    };
    return [...l].sort((a, b) => dir * cmp[k](a, b));
  }, [ctx, tab, q, inTab, levels, tactic, span, sort]);
  const counts = Object.fromEntries(TABS[scope].map(([k]) => [k, ctx.incidents.filter((i) => inTab(k, i)).length]));
  useEffect(() => {
    const cur = ctx.incidents.find((i) => i.id === ctx.selected);
    if (cur && !inTab(tab, cur)) { const t = TABS[scope].find(([k]) => inTab(k, cur)); if (t) setTab(t[0]); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx.selected]);
  const current = ctx.incidents.find((i) => i.id === ctx.selected) ?? null;
  const [title, sub] = HEAD[scope];
  const g = ctx.grouping;
  const shown = list.slice(0, 300);
  const allPicked = shown.length > 0 && shown.every((i) => picked.includes(i.id));
  const toggle = (id: string) => setPicked(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);
  const head = (k: SortKey, label: string, cls = "") => (
    <th className={`sort ${cls}`} aria-sort={sort[0] === k ? (sort[1] > 0 ? "ascending" : "descending") : "none"}>
      <button onClick={() => setSort([k, sort[0] === k ? (-sort[1] as 1 | -1) : k === "prio" ? 1 : -1])}>
        {label}{sort[0] === k && (sort[1] > 0 ? <ArrowUp size={12} aria-hidden="true" /> : <ArrowDown size={12} aria-hidden="true" />)}
      </button></th>);
  const exportCsv = () => {
    const rows = [["id", "uu_tien", "muc", "mo_luc", "nguon", "dich", "su_co", "tang", "chien_thuat", "canh_bao", "flow", "nguoi_nhan", "trang_thai"],
      ...list.map((i) => [i.id, ctx.prio(i)?.p ?? "", i.level, new Date(i.opened * 1000).toISOString(), i.src, i.dst, ctx.title(i),
        i.tier, i.tactic, i.alerts, i.flows, ctx.claims[i.id] ? ctx.policy?.roles[ctx.claims[i.id].by].name ?? "" : "", ctx.stateOf(i).text])];
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv" }));
    a.download = `su-co-${new Date().toISOString().slice(0, 16)}.csv`; a.click();
  };
  return (
    <>
      <div className="page-head">
        <div><h1>{title}</h1><p>{sub || (g ? `Một sự cố mở khi một cặp nguồn, đích có từ ${g.min_alerts} cảnh báo${g.min_alerts_new ? ` (từ ${g.min_alerts_new} nếu phần lớn là hành vi mới, tầng 2, 3)` : ""} trong ${g.window} phút và tỉ lệ cảnh báo từ ${Math.round(100 * g.min_rate)}%.` : "")}</p></div>
      </div>
      <Panel flush title="Hàng đợi" sub={`${list.length} sự cố`} actions={
        <div className="toolbar">
          <Segmented value={tab} onChange={(t) => { setTab(t); setPicked([]); }} options={TABS[scope].map(([k, l]) => [k, l, counts[k]])} />
        </div>}>
        <div className="filters">
          <label className="search"><Search size={14} aria-hidden="true" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="IP, thiết bị, họ tấn công" /></label>
          <div className="seg" aria-label="Lọc theo mức">
            {(["M2", "M3", "M4"] as Level[]).map((l) => (
              <button key={l} aria-pressed={levels.includes(l)} onClick={() => setLevels(levels.includes(l) ? levels.filter((x) => x !== l) : [...levels, l])}>{l}</button>))}
          </div>
          <select value={tactic} onChange={(e) => setTactic(e.target.value)} aria-label="Lọc theo chiến thuật">
            <option value="">Mọi chiến thuật</option>
            {tactics.map((t) => <option key={t} value={t}>{TACTIC[t] ?? t}</option>)}
          </select>
          <select value={range} onChange={(e) => setRange(e.target.value)} aria-label="Khoảng thời gian">
            {RANGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          {(levels.length > 0 || tactic || range !== "all" || q) &&
            <button className="link" onClick={() => { setLevels([]); setTactic(""); setRange("all"); setQ(""); }}>Xoá lọc</button>}
          <span className="grow" />
          <button onClick={exportCsv} disabled={!list.length}><Download size={14} aria-hidden="true" />Xuất CSV</button>
        </div>
        {picked.length > 0 && (
          <div className="bulk" role="region" aria-label="Thao tác hàng loạt">
            <b>Đã chọn {picked.length}</b>
            <button onClick={() => { ctx.claim(picked, true); setPicked([]); }}><Hand size={14} aria-hidden="true" />Nhận xử lý</button>
            <button onClick={() => { picked.forEach((id) => ctx.decide(id, "false_positive")); setPicked([]); }}><XCircle size={14} aria-hidden="true" />Đánh dấu báo nhầm</button>
            <button className="link" onClick={() => setPicked([])}>Bỏ chọn</button>
          </div>)}
        <div className="scroll tall">
          <table className="table queue">
            <thead><tr>
              <th className="cb"><input type="checkbox" aria-label="Chọn tất cả" checked={allPicked}
                onChange={() => setPicked(allPicked ? [] : shown.map((i) => i.id))} /></th>
              {scope !== "all" && head("prio", "Ưu tiên")}{head("level", "Mức")}<th>Sự cố</th><th>Nguồn → Đích</th>
              {head("alerts", "Cảnh báo", "r")}{head("opened", "Mở lúc")}<th>Người nhận</th><th>Xử lý</th></tr></thead>
            <tbody>
              {shown.map((i) => {
                const st = ctx.stateOf(i), pr = ctx.prio(i), cl = ctx.claims[i.id];
                return (
                  <tr key={i.id} tabIndex={0} aria-selected={i.id === ctx.selected} onClick={() => ctx.setSelected(i.id)}
                    onKeyDown={(e) => { if (e.key === "Enter") ctx.setSelected(i.id); }}>
                    <td className="cb" onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" aria-label={`Chọn sự cố ${i.id}`} checked={picked.includes(i.id)} onChange={() => toggle(i.id)} /></td>
                    {scope !== "all" && <td>{pr && <PrioBadge p={pr.p} />}{pr && st.pending && <small className={pr.due < ctx.now ? "wait" : ""}>{left(pr.due, ctx.now)}</small>}</td>}
                    <td><LevelBadge level={i.level} /></td>
                    <td><b className="ttl">{ctx.title(i)}</b> {i.sim && <Chip tone="strong">diễn tập</Chip>}<small>Tầng {i.tier} · {TACTIC[i.tactic] ?? i.tactic}</small></td>
                    <td><span className="mono">{i.src}</span> <span className="faint">→</span> <span className="mono">{i.dst}</span>
                      <small>{ctx.nameOf(i.src)} → {ctx.nameOf(i.dst)}</small></td>
                    <td className="r mono">{i.alerts}<small>/{i.flows} flow</small></td>
                    <td className="mono" title={new Date(i.opened * 1000).toLocaleString("vi-VN")}>{hm(i.opened)}<small>{ago(i.opened, ctx.now)}</small></td>
                    <td>{cl ? <span className="who-chip">{ctx.policy?.roles[cl.by].name ?? cl.by}</span> : <span className="faint">Chưa nhận</span>}</td>
                    <td><span className={`state ${st.pending ? "pending" : ""}`}>{st.text}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {list.length === 0 && <p className="empty">Không có sự cố khớp bộ lọc.</p>}
          {list.length > 300 && <p className="fine pad">Hiện 300 sự cố đầu theo thứ tự đang chọn, trên tổng {list.length}.</p>}
        </div>
      </Panel>
      <Drawer open={!!current} onClose={() => ctx.setSelected(null)} label={current ? ctx.title(current) : ""}>
        {current && <Detail ctx={ctx} inc={current} />}
      </Drawer>
    </>
  );
}

/** Nút xử lý theo vai trò và trạng thái. L1 không được quyết định sự cố thuộc L2; L2 làm được mọi việc của L1. */
function Actions({ ctx, inc }: { ctx: Ctx; inc: Incident }) {
  const st = ctx.stateOf(inc), dec = ctx.decisions[inc.id];
  const plan = ctx.policy ? planFor(ctx.policy, inc.level, ctx.roleOf(inc.dst)) : null;
  const [ok, why] = ctx.policy ? canDecide(ctx.policy, inc.level, ctx.role) : [false, ""];
  const lead = ctx.role === "lead";
  if (dec && dec.decision !== "escalated")
    return <div className="decide"><span className="muted">{st.text}, {st.by}</span>
      {(lead || dec.by === ctx.role) && <button onClick={() => ctx.decide(inc.id, null)}>Hoàn tác</button>}</div>;
  if (st.by === "Trợ lý AI")
    return <div className="decide"><span className="muted">{st.text}</span>
      {lead ? <><button className="primary" onClick={() => ctx.decide(inc.id, "approved")}><CheckCircle2 size={14} aria-hidden="true" />Giữ hành động</button>
        <button onClick={() => ctx.decide(inc.id, "rejected")}>Gỡ hành động</button></>
        : <span className="lock"><ShieldQuestion size={14} aria-hidden="true" />Trưởng ca rà soát</span>}</div>;
  if (!st.pending || !plan?.approver || inc.status !== "open") return <div className="decide"><span className="muted">{st.text}</span></div>;
  if (st.owner === "l2" && !lead)
    return <div className="decide"><span className="wait">{st.text}</span>
      <span className="lock"><ShieldQuestion size={14} aria-hidden="true" />Thuộc quyền trưởng ca (L2)</span></div>;
  const can = ok || (dec?.decision === "escalated" && lead);
  return (
    <div className="decide">
      <span className="wait">{st.text}</span>
      {can ? <>
        <button className="primary" onClick={() => ctx.decide(inc.id, "approved")}><CheckCircle2 size={14} aria-hidden="true" />Duyệt: {plan.actionName.toLowerCase()}</button>
        <button onClick={() => ctx.decide(inc.id, "rejected")}>Từ chối</button>
      </> : <span className="lock"><ShieldQuestion size={14} aria-hidden="true" />{why}</span>}
      <button onClick={() => ctx.decide(inc.id, "false_positive")}><XCircle size={14} aria-hidden="true" />Báo nhầm</button>
      {!lead && <button onClick={() => ctx.decide(inc.id, "escalated")}><ArrowUpRight size={14} aria-hidden="true" />Chuyển L2</button>}
    </div>
  );
}

function Detail({ ctx, inc }: { ctx: Ctx; inc: Incident }) {
  const fam = ctx.labels?.families[inc.family];
  const plan = ctx.policy ? planFor(ctx.policy, inc.level, ctx.roleOf(inc.dst)) : null;
  const pr = ctx.prio(inc);
  const truth = Object.keys(inc.truth ?? {});
  const d3name = (id: string) => {
    for (const groups of Object.values(fam?.d3fend ?? {})) for (const items of Object.values(groups)) {
      const hit = items.find(([x]) => x === id); if (hit) return hit[1];
    }
    return id;
  };
  return (
    <>
      <Panel>
        <div className="d-head"><LevelBadge level={inc.level} />
          <div className="grow"><h3>{ctx.title(inc)} {inc.sim && <Chip tone="strong">diễn tập</Chip>}</h3>
            <p>{TIER[inc.tier]} · {TACTIC[inc.tactic] ?? inc.tactic}{inc.tier === 3 ? ` · họ gần nhất: ${ctx.famName(inc.family)}` : ""}</p></div>
          {ctx.claims[inc.id]
            ? <button onClick={() => ctx.claim([inc.id], false)} title="Trả sự cố về hàng đợi">Trả lại</button>
            : <button className="primary" onClick={() => ctx.claim([inc.id], true)}><Hand size={14} aria-hidden="true" />Nhận xử lý</button>}
          {inc.status === "open" && <button onClick={() => ctx.go("network")} title="Xem trên sơ đồ mạng"><Network size={14} aria-hidden="true" /></button>}
          <button onClick={() => window.print()} title="In báo cáo sự cố"><Printer size={14} aria-hidden="true" /></button></div>
        {inc.sim && <p className="fine">Sự cố diễn tập: flow tấn công thật chưa dùng khi huấn luyện, điểm do HC-CLOSR chấm sẵn; bạn phát động từ trang Diễn tập tấn công.</p>}
        <KV rows={[
          ["Ưu tiên", pr ? <span key="p"><PrioBadge p={pr.p} /> {pr.why.join("; ")}. Xử lý trong {pr.sla} phút{ctx.stateOf(inc).pending ? `, ${left(pr.due, ctx.now)}` : ""}</span> : "–"],
          ["Kết nối", <span key="k"><button className="link mono" onClick={() => ctx.setDevice(inc.src)}>{inc.src}</button> {ctx.nameOf(inc.src)} → <button className="link mono" onClick={() => ctx.setDevice(inc.dst)}>{inc.dst}</button> {ctx.nameOf(inc.dst)}</span>],
          ["Thời gian", `${hm(inc.opened)} đến ${hm(inc.last)}${inc.status === "closed" ? ", đã đóng" : ""}`],
          ["Cảnh báo", `${inc.alerts} trên ${inc.flows} flow`],
          [inc.tier === 3 ? "ATT&CK (họ gần nhất)" : "ATT&CK", fam?.attack.length ? <span key="a">{fam.attack.map((t) => <Ext key={t.id} href={attackUrl(t.id)}>{t.id} {t.name}</Ext>)}</span> : "Không có kỹ thuật tương ứng"],
          ["Nhãn đối chiếu", truth.length ? truth.map(ctx.famName).join(", ") : "Bình thường: đây là báo nhầm"],
        ]} />
        <p className="fine">Nhãn đối chiếu là nhãn đã gán lại của các flow, chỉ để kiểm tra; mô hình không dùng.</p>
      </Panel>

      <Panel title="Kế hoạch ứng phó" sub={`R = L × I = ${inc.L} × ${inc.I} = ${inc.R}`}>
        {plan && <>
          <div className="plan">
            <div><span>Hành động</span><strong>{plan.actionName}</strong><small>{plan.actionDesc}</small></div>
            <div><span>Thời hạn</span><strong>{plan.ttl ? `${plan.ttl} phút` : "Không giới hạn"}</strong><small>{plan.reversible ? "Đảo ngược được" : "Khó đảo ngược"}</small></div>
            <div><span>Người duyệt</span><strong>{plan.approver ?? "Không cần"}</strong><small>Thực hiện: {plan.executor}</small></div>
          </div>
          <p className="perm"><Bot size={14} aria-hidden="true" /> Trợ lý AI: {plan.aiText.toLowerCase()}.</p>
        </>}
        <h4>Biện pháp D3FEND</h4>
        <div className="chips">{inc.d3fend_now.map((m) => <Ext key={m} href={d3fendByName(m)}><Chip>{m}</Chip></Ext>)}</div>
        {inc.d3fend_later.length > 0 && <><h4>Củng cố sau</h4>
          <div className="chips">{inc.d3fend_later.map((m) => <Ext key={m} href={d3fendByName(m)}><Chip tone="muted">{m}</Chip></Ext>)}</div></>}
        <Actions ctx={ctx} inc={inc} />
      </Panel>

      {fam?.ai && (
        <Panel title="Trợ lý AI" sub={`${fam.ai.model}, đọc tài liệu nhãn ATT&CK v${fam.ai.attack_version}; chỉ đề xuất`}>
          {inc.tier === 3 && <p className="fine">Tầng 3: hành vi mới, nhận định dưới đây là của họ gần nhất và chỉ để tham khảo.</p>}
          <p>{fam.ai.summary}</p>
          <h4>Cần kiểm tra</h4>
          <ul className="list">{fam.ai.check.map((c) => <li key={c}>{c}</li>)}</ul>
          {fam.ai.recommend.length > 0 ? <><h4>Đề xuất</h4>
            <ul className="list">{fam.ai.recommend.map((r) => <li key={r.d3fend}>
              <Ext href={d3fendByName(d3name(r.d3fend))}>{d3name(r.d3fend)} ({r.d3fend})</Ext>: {r.why}</li>)}</ul></>
            : <p className="fine">D3FEND chưa có biện pháp cho kỹ thuật này; AI không đề xuất.</p>}
          <p className="fine">Nguồn đã truy xuất: {fam.ai.retrieved.join(", ")}. Trích dẫn: {fam.ai.cites.join(", ") || "không"}.</p>
        </Panel>
      )}

      <Evidence inc={inc} thr={ctx.card?.model.threshold.value} />
      <Activity ctx={ctx} inc={inc} />
    </>
  );
}

/** Nhật ký của sự cố: hệ thống mở, AI tự làm khi hết giờ chờ, người nhận, quyết định, ghi chú. */
function Activity({ ctx, inc }: { ctx: Ctx; inc: Incident }) {
  const [text, setText] = useState("");
  const name = (r: string) => ctx.policy?.roles[r as keyof typeof ctx.policy.roles]?.name ?? r;
  const ev: [number, string, string][] = [[inc.opened, "Hệ thống", `Mở sự cố: ${inc.alerts} cảnh báo trên ${inc.flows} flow, mức ${inc.level}`]];
  const st = ctx.stateOf(inc);
  if (st.by === "Trợ lý AI" && ctx.policy) ev.push([inc.opened + ctx.policy.ai.timeout_min * 60, "Trợ lý AI", st.text]);
  const cl = ctx.claims[inc.id];
  if (cl) ev.push([cl.at, name(cl.by), "Nhận xử lý"]);
  const d = ctx.decisions[inc.id];
  if (d) ev.push([d.at, name(d.by), { approved: "Duyệt hành động", rejected: "Từ chối hành động", escalated: "Chuyển trưởng ca",
    false_positive: "Xác minh là báo nhầm" }[d.decision]]);
  for (const n of ctx.notes[inc.id] ?? []) ev.push([n.at, name(n.by), n.text]);
  if (inc.status === "closed") ev.push([inc.last + 600, "Hệ thống", "Đóng sự cố sau 10 phút không còn cảnh báo"]);
  ev.sort((a, b) => a[0] - b[0]);
  return (
    <Panel title="Hoạt động" sub="Nhật ký thao tác và ghi chú của người trực">
      <ol className="timeline">{ev.map(([t, who, what], k) => (
        <li key={k}><span className="mono">{hm(t)}</span><b>{who}</b><span>{what}</span></li>))}</ol>
      <form className="note" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { ctx.addNote(inc.id, text.trim()); setText(""); } }}>
        <MessageSquare size={14} aria-hidden="true" />
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Thêm ghi chú: đã kiểm tra gì, liên hệ ai" aria-label="Ghi chú" />
        <button type="submit" disabled={!text.trim()}>Lưu</button>
      </form>
    </Panel>
  );
}

function Evidence({ inc, thr }: { inc: Incident; thr?: number }) {
  const ev = inc.evidence ?? [];
  if (!ev.length) return null;
  const t0 = Math.min(...ev.map((e) => e.t0)), t1 = Math.max(...ev.map((e) => e.t1));
  const filter = `ip.addr==${inc.src} && ip.addr==${inc.dst} && frame.time_epoch>=${(t0 / 1000).toFixed(3)} && frame.time_epoch<=${(t1 / 1000 + 0.001).toFixed(3)}`;
  return (
    <Panel title="Bằng chứng kỹ thuật" sub={`${ev.length} flow bị cảnh báo gần nhất`}>
      <div className="scroll">
        <table className="table compact">
          <thead><tr><th>Thời điểm gốc (UTC)</th><th>Cổng</th><th className="r">Gói</th><th className="r">Byte</th><th className="r">ms</th><th className="r">SYN/RST/FIN</th><th className="r">Điểm OOD</th></tr></thead>
          <tbody>{ev.map((e, k) => (
            <tr key={k}><td className="mono">{utc(e.t0)}</td><td className="mono">{PROTO[e.proto] ?? e.proto} {e.sport}→{e.dport}</td>
              <td className="r mono">{big(e.feat.bidirectional_packets)}</td><td className="r mono">{big(e.feat.bidirectional_bytes)}</td>
              <td className="r mono">{big(e.feat.bidirectional_duration_ms)}</td>
              <td className="r mono">{e.feat.bidirectional_syn_packets}/{e.feat.bidirectional_rst_packets}/{e.feat.bidirectional_fin_packets}</td>
              <td className="r mono">{num(e.score, 2)}</td></tr>))}
          </tbody>
        </table>
      </div>
      {thr !== undefined && <p className="fine">Ngưỡng điểm OOD {num(thr)}: phân vị 95 trên flow đã biết ở tập val.</p>}
      <h4>Đặc trưng lệch nhiều nhất so với flow bình thường</h4>
      <ul className="list">{ev[0].top.map((t) => (
        <li key={t.name}><code>{t.name}</code> = {big(t.value)}, trung vị bình thường {big(t.median)}, lệch {num(t.z, 1)} IQR</li>))}</ul>
      <h4><FileSearch size={14} aria-hidden="true" /> Kiểm chứng trên gói tin gốc</h4>
      <p className="fine">Mở tệp PCAP của DataSense bằng Wireshark và dán bộ lọc:</p>
      <code className="code">{(inc.files ?? []).map((f) => `${f}.pcap`).join(", ")}</code>
      <code className="code">{filter}</code>
    </Panel>
  );
}
