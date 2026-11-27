"use client";

import { ArrowUpRight, Bot, CheckCircle2, FileSearch, Network, Search, ShieldQuestion, XCircle } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { Ctx } from "../ctx";
import type { Incident } from "../lib";
import { attackUrl, big, byPriority, canDecide, d3fendByName, hm, left, num, planFor, PROTO, TACTIC, TIER, utc } from "../lib";
import { Chip, Ext, KV, LevelBadge, Panel, PrioBadge, Segmented } from "../ui";

type Scope = "l1" | "l2" | "all";
const TABS: Record<Scope, [string, string][]> = {
  l1: [["todo", "Cần xử lý"], ["l2", "Thuộc L2"], ["done", "Đã xử lý"]],
  l2: [["approve", "Chờ L2 duyệt"], ["ai", "AI đã tự làm"], ["overdue", "L1 quá hạn"], ["done", "Đã xử lý"]],
  all: [["open", "Đang mở"], ["pending", "Chờ duyệt"], ["all", "Tất cả"]],
};
const HEAD: Record<Scope, [string, string]> = {
  l1: ["Hàng đợi L1", "Sự cố mức M2, M3 do chuyên viên trực duyệt, xếp theo ưu tiên P1 đến P4. M4 và sự cố đã chuyển lên thuộc trưởng ca."],
  l2: ["Bàn trưởng ca", "Duyệt M4 và sự cố L1 chuyển lên, rà soát hành động AI tự làm khi hết giờ chờ, theo dõi sự cố L1 quá hạn."],
  all: ["Tất cả sự cố", "Một sự cố mở khi một cặp nguồn, đích có từ 5 cảnh báo trong 5 phút và tỉ lệ cảnh báo từ 30%."],
};

export default function Incidents({ ctx, scope }: { ctx: Ctx; scope: Scope }) {
  const [tab, setTab] = useState(TABS[scope][0][0]);
  const [q, setQ] = useState("");
  useEffect(() => setTab(TABS[scope][0][0]), [scope]);
  const inTab = useMemo(() => (t: string, i: Incident) => {
    const st = ctx.stateOf(i), d = ctx.decisions[i.id], pr = ctx.prio(i);
    switch (t) {
      case "todo": return st.pending && st.owner === "l1";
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
  const list = useMemo(() => {
    const l = ctx.incidents.filter((i) => {
      if (!inTab(tab, i)) return false;
      const text = `${i.src} ${i.dst} ${ctx.nameOf(i.src)} ${ctx.nameOf(i.dst)} ${ctx.famName(i.family)} ${i.level}`.toLowerCase();
      return !q || text.includes(q.toLowerCase());
    });
    return scope !== "all" && ctx.policy ? [...l].sort(byPriority(ctx.policy, ctx.roleOf)) : l;
  }, [ctx, tab, q, scope, inTab]);
  const counts = Object.fromEntries(TABS[scope].map(([k]) => [k, ctx.incidents.filter((i) => inTab(k, i)).length]));
  // sự cố vừa chọn (ví dụ vừa phát động diễn tập) nằm ở thẻ khác thì chuyển sang thẻ đó
  useEffect(() => {
    const cur = ctx.incidents.find((i) => i.id === ctx.selected);
    if (cur && !inTab(tab, cur)) { const t = TABS[scope].find(([k]) => inTab(k, cur)); if (t) setTab(t[0]); }
    // cuộn tới dòng đang chọn (ví dụ vừa bấm một đường trên sơ đồ mạng)
    const id = setTimeout(() => document.querySelector('.table tr[aria-selected="true"]')?.scrollIntoView({ block: "nearest" }), 50);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx.selected]);
  const current = ctx.incidents.find((i) => i.id === ctx.selected) ?? null;
  const [title, sub] = HEAD[scope];
  return (
    <>
      <div className="page-head">
        <div><h1>{title}</h1><p>{sub}</p></div>
      </div>
      <div className="split">
        <Panel flush title="Hàng đợi" actions={
          <div className="toolbar">
            <label className="search"><Search size={14} aria-hidden="true" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="IP, thiết bị, họ tấn công" /></label>
            <Segmented value={tab} onChange={setTab} options={TABS[scope].map(([k, l]) => [k, l, counts[k]])} />
          </div>}>
          <div className="scroll tall">
            <table className="table">
              <thead><tr>{scope !== "all" && <th>Ưu tiên</th>}<th>Mức</th><th>Mở lúc</th><th>Nguồn</th><th>Đích</th><th>Phân loại</th><th className="r">Cảnh báo</th><th>Xử lý</th></tr></thead>
              <tbody>
                {list.slice(0, 300).map((i) => {
                  const st = ctx.stateOf(i), pr = ctx.prio(i);
                  return (
                    <tr key={i.id} tabIndex={0} aria-selected={i.id === ctx.selected} onClick={() => ctx.setSelected(i.id)}
                      onKeyDown={(e) => { if (e.key === "Enter") ctx.setSelected(i.id); }}>
                      {scope !== "all" && <td>{pr && <PrioBadge p={pr.p} />}{pr && st.pending && <small className={pr.due < ctx.now ? "wait" : ""}>{left(pr.due, ctx.now)}</small>}</td>}
                      <td><LevelBadge level={i.level} /></td>
                      <td className="mono">{hm(i.opened)}</td>
                      <td><span className="mono">{i.src}</span><small>{ctx.nameOf(i.src)}</small></td>
                      <td><span className="mono">{i.dst}</span><small>{ctx.nameOf(i.dst)}</small></td>
                      <td>{ctx.famName(i.family)} {i.sim && <Chip tone="strong">diễn tập</Chip>}<small>Tầng {i.tier} · {TACTIC[i.tactic] ?? i.tactic}</small></td>
                      <td className="r mono">{i.alerts}/{i.flows}</td>
                      <td className={st.pending ? "wait" : "muted"}>{st.text}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {list.length === 0 && <p className="empty">Không có sự cố trong mục này.</p>}
            {list.length > 300 && <p className="fine pad">Hiện 300 sự cố ưu tiên cao nhất trên {list.length}.</p>}
          </div>
        </Panel>
        <div className="detail">{current ? <Detail ctx={ctx} inc={current} /> : <Panel><p className="empty">Chọn một sự cố để xem kế hoạch ứng phó và bằng chứng.</p></Panel>}</div>
      </div>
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
          <div className="grow"><h3>{ctx.famName(inc.family)} {inc.sim && <Chip tone="strong">diễn tập</Chip>}</h3>
            <p>{TIER[inc.tier]} · {TACTIC[inc.tactic] ?? inc.tactic}</p></div>
          {inc.status === "open" && <button onClick={() => ctx.go("network")}><Network size={14} aria-hidden="true" /> Xem trên sơ đồ mạng</button>}</div>
        {inc.sim && <p className="fine">Sự cố diễn tập: flow tấn công thật chưa dùng khi huấn luyện, điểm do HC-CLOSR chấm sẵn; bạn phát động từ trang Diễn tập tấn công.</p>}
        <KV rows={[
          ["Ưu tiên", pr ? <span key="p"><PrioBadge p={pr.p} /> {pr.why.join("; ")}. Xử lý trong {pr.sla} phút{ctx.stateOf(inc).pending ? `, ${left(pr.due, ctx.now)}` : ""}</span> : "–"],
          ["Kết nối", <span key="k"><span className="mono">{inc.src}</span> {ctx.nameOf(inc.src)} → <span className="mono">{inc.dst}</span> {ctx.nameOf(inc.dst)}</span>],
          ["Thời gian", `${hm(inc.opened)} đến ${hm(inc.last)}${inc.status === "closed" ? ", đã đóng" : ""}`],
          ["Cảnh báo", `${inc.alerts} trên ${inc.flows} flow`],
          ["ATT&CK", fam?.attack.length ? <span key="a">{fam.attack.map((t) => <Ext key={t.id} href={attackUrl(t.id)}>{t.id} {t.name}</Ext>)}</span> : "Không có kỹ thuật tương ứng"],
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
    </>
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
