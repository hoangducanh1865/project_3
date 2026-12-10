"use client";

import type { Ctx } from "../ctx";
import type { Incident, Level, Live } from "../lib";
import { ago, buildEdges, LRANK, nf, TACTIC } from "../lib";
import { AlertChart, BarList, LevelBadge, Panel, Stat, Topology } from "../ui";

/** Tổng quan theo các chỉ số một ca trực SOC theo dõi: việc đang mở theo mức, việc chờ mình, quá hạn, thời gian phát
 * hiện; phân bố theo chiến thuật ATT&CK và thiết bị bị nhắm. Không đưa chỉ số cần nhãn thật (tỉ lệ báo nhầm) lên đây:
 * chúng ở trang Đánh giá mô hình. */
export default function Overview({ ctx, live }: { ctx: Ctx; live: Live | null }) {
  const s = live?.summary;
  const open = ctx.incidents.filter((i) => i.status === "open");
  const mine = ctx.incidents.filter((i) => { const st = ctx.stateOf(i); return st.pending && st.owner === (ctx.role === "lead" ? "l2" : "l1"); });
  const overdue = mine.filter((i) => { const p = ctx.prio(i); return p && p.due < ctx.now; });
  const byLevel = (["M4", "M3", "M2"] as Level[]).map((l) => [l, open.filter((i) => i.level === l).length] as const);
  const devices = ctx.sources?.devices ?? ctx.card?.devices ?? [];
  const edges = buildEdges(ctx.incidents);
  const day = ctx.incidents.filter((i) => ctx.now - i.opened <= 86400);
  const tactics = count(day, (i) => (i.tier === 3 ? "unknown" : i.tactic));
  const targets = count(open, (i) => i.dst).slice(0, 6);
  const maxLevel = (ip: string) => open.filter((i) => i.dst === ip).reduce<Level>((m, i) => (LRANK[i.level] > LRANK[m] ? i.level : m), "M0");
  return (
    <>
      <div className="page-head">
        <div><h1>Tổng quan ca trực</h1><p>Mạng IIoT 45 thiết bị của DataSense. Mỗi phút phát lại flow thật chưa dùng để huấn luyện, phân tích bằng HC-CLOSR.</p></div>
      </div>
      <section className="stats">
        <Stat label="Sự cố đang mở" value={live ? open.length : undefined}
          hint={byLevel.map(([l, n]) => `${l}: ${n}`).join(" · ")} onClick={() => ctx.go("incidents")} />
        <Stat label="Chờ tôi duyệt" value={live ? mine.length : undefined} hint={ctx.policy?.roles[ctx.role].name}
          onClick={() => ctx.go(ctx.role === "lead" ? "l2" : "l1")} />
        <Stat label="Quá hạn xử lý" value={live ? overdue.length : undefined} hint="theo thời hạn của bậc P1 đến P4" tone={overdue.length ? "warn" : undefined} />
        <Stat label="Thời gian phát hiện" value={s ? (s.ttd_median === null ? "–" : `${s.ttd_median} phút`) : undefined}
          hint="trung vị, từ lúc chiến dịch bắt đầu đến khi mở sự cố" />
        <Stat label="Cảnh báo trong 60 phút" value={s ? nf(s.alerts_60m) : undefined} hint={s ? `trên ${nf(s.flows_60m)} flow` : undefined} />
      </section>
      <div className="grid-2">
        <Panel title="Lưu lượng và cảnh báo" sub="Mỗi cột là một phút, 60 phút gần nhất">
          {live && live.series.length > 0 ? <AlertChart points={live.series} /> : <p className="empty">Đang tải...</p>}
        </Panel>
        <Panel title="Sự cố theo chiến thuật ATT&CK" sub="Sự cố mở trong 24 giờ; tầng 3 (hành vi mới) tính là chưa xác định">
          <BarList items={tactics.map(([k, n]) => ({ label: TACTIC[k] ?? k, value: n }))} />
        </Panel>
      </div>
      <div className="grid-2">
        <Panel title="Sự cố mới nhất" flush actions={<button className="link" onClick={() => ctx.go("incidents")}>Xem tất cả</button>}>
          <ul className="feed">
            {ctx.incidents.slice(0, 6).map((i) => {
              const st = ctx.stateOf(i);
              return (
                <li key={i.id}>
                  <button onClick={() => ctx.go("incidents", i.id)}>
                    <LevelBadge level={i.level} />
                    <span className="feed-main"><b>{ctx.title(i)}</b>
                      <small>{ctx.nameOf(i.src)} → {ctx.nameOf(i.dst)} · {TACTIC[i.tactic] ?? i.tactic}</small></span>
                    <span className="feed-side"><small>{ago(i.opened, ctx.now)}</small><small className={st.pending ? "wait" : ""}>{st.text}</small></span>
                  </button>
                </li>
              );
            })}
          </ul>
          {ctx.incidents.length === 0 && <p className="empty">Chưa có sự cố.</p>}
        </Panel>
        <Panel title="Thiết bị bị nhắm nhiều nhất" sub="Theo số sự cố đang mở có thiết bị là đích" flush>
          <table className="table compact">
            <thead><tr><th>Thiết bị</th><th>Vai trò</th><th>Mức cao nhất</th><th className="r">Sự cố</th></tr></thead>
            <tbody>{targets.map(([ip, n]) => (
              <tr key={ip} onClick={() => ctx.setDevice(ip)}><td><span className="mono">{ip}</span><small>{ctx.nameOf(ip)}</small></td>
                <td>{ctx.roleOf(ip) ?? "ngoài danh mục"}</td><td><LevelBadge level={maxLevel(ip)} /></td><td className="r mono">{n}</td></tr>))}
            </tbody>
          </table>
          {targets.length === 0 && <p className="empty">Không có sự cố đang mở.</p>}
        </Panel>
      </div>
      <Panel title="Sơ đồ mạng" sub={`${edges.length} cặp nguồn–đích đang có sự cố mở; bấm một đường để mở sự cố`}>
        <Topology devices={devices} edges={edges} onPickEdge={(e) => ctx.goIncident(e.rep)}
          onPickNode={(ip) => ctx.setDevice(ip)} />
      </Panel>
    </>
  );
}

function count(list: Incident[], key: (i: Incident) => string): [string, number][] {
  const m = new Map<string, number>();
  for (const i of list) m.set(key(i), (m.get(key(i)) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}
