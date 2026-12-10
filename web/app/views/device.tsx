"use client";

import type { Ctx } from "../ctx";
import { ago, LRANK, TACTIC } from "../lib";
import { Drawer, KV, LevelBadge, Panel } from "../ui";

/** Ngăn kéo thiết bị: thông tin trong danh mục tài sản, mức quan trọng dùng để xếp ưu tiên, các sự cố liên quan. */
export default function DeviceDrawer({ ctx }: { ctx: Ctx }) {
  const ip = ctx.device;
  const d = (ctx.sources?.devices ?? []).find((x) => x.ip === ip);
  const incs = ctx.incidents.filter((i) => i.src === ip || i.dst === ip).sort((a, b) => b.opened - a.opened);
  const open = incs.filter((i) => i.status === "open");
  const crit = ctx.policy && d ? ctx.policy.priority.asset[d.role] ?? ctx.policy.priority.asset.default : null;
  const files = (ctx.sources?.files ?? []).filter((f) => d && f.targets.includes(d.device_name)).length;
  return (
    <Drawer open={!!ip} onClose={() => ctx.setDevice(null)} label={d?.device_name ?? ip ?? ""}>
      {ip && <>
        <Panel>
          <div className="d-head"><div className="grow"><h3>{d?.device_name ?? "Ngoài danh mục tài sản"}</h3>
            <p className="mono">{ip}</p></div></div>
          <KV rows={[
            ["Vai trò", d ? d.role : "Không có trong danh mục: IP giả mạo, multicast hoặc máy ngoài mạng"],
            ["Loại", d?.type ?? "–"],
            ["MAC", d?.mac ? <span className="mono" key="m">{d.mac}</span> : "–"],
            ["Mức quan trọng", crit ? `${crit} (1 cao nhất), dùng để xếp ưu tiên sự cố có thiết bị là đích` : "–"],
            ["Sự cố", `${open.length} đang mở, ${incs.length} trong vòng phát lại`],
            ["Tệp PCAP nhắm vào", d ? `${files} tệp` : "–"],
          ]} />
        </Panel>
        <Panel title="Sự cố liên quan" flush>
          <table className="table compact">
            <thead><tr><th>Mức</th><th>Sự cố</th><th>Hướng</th><th>Mở</th></tr></thead>
            <tbody>{incs.slice(0, 40).map((i) => (
              <tr key={i.id} onClick={() => { ctx.setDevice(null); ctx.goIncident(i.id); }}>
                <td><LevelBadge level={i.level} /></td>
                <td>{ctx.title(i)}<small>{TACTIC[i.tactic] ?? i.tactic}{i.status === "closed" ? " · đã đóng" : ""}</small></td>
                <td>{i.dst === ip ? `bị nhắm từ ${ctx.nameOf(i.src)}` : `là nguồn, tới ${ctx.nameOf(i.dst)}`}</td>
                <td>{ago(i.opened, ctx.now)}</td></tr>))}</tbody>
          </table>
          {incs.length === 0 && <p className="empty">Không có sự cố liên quan.</p>}
        </Panel>
        {open.length > 0 && <p className="fine">Mức cao nhất đang mở: {open.reduce((m, i) => (LRANK[i.level] > LRANK[m] ? i.level : m), open[0].level)}.</p>}
      </>}
    </Drawer>
  );
}
