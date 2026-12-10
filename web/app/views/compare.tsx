"use client";

import { useMemo, useState } from "react";
import type { Ctx } from "../ctx";
import type { AttackScenario, Live, Row, Verdict } from "../lib";
import { num, pct } from "../lib";
import { Chip, LevelBadge, Panel, Stat } from "../ui";

const MODELS: ["xgboost" | "closr" | "hc_closr", string, string][] = [
  ["xgboost", "XGBoost", "Phân loại có giám sát, chỉ biết các họ đã học"],
  ["closr", "CLOSR [16]", "Mô hình gốc: họ gần nhất hoặc báo không rõ, không có chiến thuật"],
  ["hc_closr", "HC-CLOSR", "Đề xuất: điểm tấn công F, phân 3 tầng, chiến thuật và biện pháp D3FEND"],
];

function rate(v?: Verdict) { return v ? v.alerts / Math.max(1, v.flows) : 0; }

function Conclusion({ ctx, m, v }: { ctx: Ctx; m: string; v?: Verdict }) {
  if (!v) return <span className="muted">Chưa có số liệu</span>;
  const lab = (l: string) => (l === "unknown" ? "Không rõ (OOD)" : l === "benign" ? "Bình thường" : ctx.famName(l));
  if (m === "hc_closr") {
    const t = v.tiers ?? {};
    const TN: Record<string, string> = { "1": "tầng 1, họ đã biết", "2": "tầng 2, biến thể của chiến thuật đã biết", "3": "tầng 3, hành vi mới" };
    return <span>{["1", "2", "3"].filter((k) => (t[k] ?? 0) > 0).map((k) => `${TN[k]}: ${t[k]}`).join("; ") || "Không cảnh báo"}</span>;
  }
  return <span>{(v.labels ?? []).map(([l, n]) => `${lab(l)}: ${n}`).join(", ") || "Không cảnh báo"}</span>;
}

/** Nhận xét ngắn sinh từ số liệu của kịch bản. */
function insight(ctx: Ctx, s: AttackScenario) {
  const c = s.compare ?? {};
  const hc = rate(c.hc_closr), other = Math.max(rate(c.xgboost), rate(c.closr));
  const unknown = (c.closr?.labels ?? []).find(([l]) => l === "unknown")?.[1] ?? 0;
  const wrong = (c.xgboost?.labels ?? []).filter(([l]) => l !== s.family).reduce((n, [, x]) => n + x, 0);
  const out: string[] = [];
  const why = "điểm F đo độ lệch so với lưu lượng bình thường, nên vẫn bắt được flow không giống họ nào đã học.";
  if (hc - other >= 0.3) out.push(`HC-CLOSR cảnh báo nhiều hơn hẳn: ${why}`);
  else if (hc - other >= 0.1) out.push(`HC-CLOSR cảnh báo nhiều hơn: ${why}`);
  else if (other - hc >= 0.1) out.push("Ở kịch bản này HC-CLOSR cảnh báo ít hơn mô hình khác.");
  else out.push("Ba mô hình phát hiện gần như nhau.");
  if (s.known && wrong > 0) out.push(`XGBoost gán ${wrong} flow sang họ khác (${ctx.famName(s.family)} là họ đã học).`);
  if (!s.known && wrong > 0) out.push(`XGBoost gán các flow cảnh báo vào họ đã học (${(c.xgboost?.labels ?? []).map(([l]) => ctx.famName(l)).join(", ")}), nên biện pháp đề xuất là của họ khác.`);
  if (unknown > 0) out.push(`CLOSR [16] báo không rõ ${unknown} flow nhưng không có chiến thuật để chọn biện pháp.`);
  if ((c.hc_closr?.tiers?.["3"] ?? 0) > 0) out.push(`HC-CLOSR xếp ${c.hc_closr?.tiers?.["3"]} flow vào tầng 3 và chuyển cho người duyệt.`);
  return out.join(" ");
}

export function ScenarioCard({ ctx, s }: { ctx: Ctx; s: AttackScenario }) {
  const c = s.compare ?? {};
  const best = Math.max(...MODELS.map(([k]) => rate(c[k])));
  return (
    <>
    <p className="insight">{insight(ctx, s)}</p>
    <div className="cmp-grid">
      {MODELS.map(([k, name, desc]) => {
        const v = c[k];
        return (
          <div key={k} className={`cmp-card ${k === "hc_closr" ? "ours" : ""}`}>
            <div className="cmp-head"><strong>{name}</strong><small>{desc}</small></div>
            <div className="cmp-num">{v ? pct(rate(v)) : "–"}<small>{v ? `${v.alerts}/${v.flows} flow tấn công bị cảnh báo` : ""}</small></div>
            {v && rate(v) === best && best > 0 && <Chip tone="strong">phát hiện nhiều nhất</Chip>}
            <dl className="kv">
              <div><dt>Kết luận</dt><dd><Conclusion ctx={ctx} m={k} v={v} /></dd></div>
              <div><dt>Mở sự cố</dt><dd>{v ? (v.opens ? "Có" : "Không, dưới ngưỡng gom") : "–"}</dd></div>
              <div><dt>Ứng phó</dt><dd>{v?.level ? <LevelBadge level={v.level} /> : "–"} {k === "closr" && v?.labels?.some(([l]) => l === "unknown") ? "flow không rõ chỉ được cảnh báo, không chọn được biện pháp" : ""}</dd></div>
            </dl>
          </div>
        );
      })}
    </div>
    </>
  );
}

function Table({ rows, cal }: { rows: Row[]; cal?: Row[] }) {
  const calOf = (m: string) => cal?.find((r) => r.model === m);
  const top = Math.max(...rows.map((r) => r.tpr));
  return (
    <div className="scroll">
      <table className="table compact static">
        <thead><tr><th>Mô hình</th><th className="r">AUROC</th><th className="r">TPR tại ngưỡng</th><th className="r">FPR tại ngưỡng</th>
          {cal && <><th className="r">AUROC, có hiệu chỉnh</th><th className="r">TPR, có hiệu chỉnh</th><th className="r">FPR, có hiệu chỉnh</th></>}<th className="r">Số lần chạy</th></tr></thead>
        <tbody>{rows.map((r) => {
          const c = calOf(r.model);
          return (
            <tr key={r.model} className={r.model.startsWith("hc_closr") ? "ours" : ""}>
              <td>{r.name}</td>
              <td className="r mono">{num(r.auroc)}{r.sd_auroc !== undefined && <small>± {num(r.sd_auroc)}</small>}</td>
              <td className={`r mono ${r.tpr === top ? "strong" : ""}`}>{num(r.tpr)}{r.sd_tpr !== undefined && <small>± {num(r.sd_tpr)}</small>}</td>
              <td className="r mono">{num(r.fpr)}</td>
              {cal && <><td className="r mono">{c ? num(c.auroc) : "–"}</td><td className="r mono">{c ? num(c.tpr) : "–"}</td><td className="r mono">{c ? num(c.fpr) : "–"}</td></>}
              <td className="r mono">{r.n}</td>
            </tr>
          );
        })}</tbody>
      </table>
    </div>
  );
}

export default function CompareView({ ctx, live }: { ctx: Ctx; live: Live | null }) {
  const sc = useMemo(() => (ctx.attacks?.scenarios ?? []).filter((s) => s.compare), [ctx.attacks]);
  // kịch bản tiêu biểu: họ bị giấu trước, rồi họ mà HC-CLOSR và XGBoost chênh nhau nhiều nhất
  const order = useMemo(() => [...sc].sort((a, b) => Number(a.known) - Number(b.known)
    || Math.abs(rate(b.compare?.hc_closr) - rate(b.compare?.xgboost)) - Math.abs(rate(a.compare?.hc_closr) - rate(a.compare?.xgboost))), [sc]);
  const [pick, setPick] = useState<string | null>(null);
  const cur = order.find((s) => s.family === pick) ?? order[0];
  const cmp = ctx.compare;
  return (
    <>
      <div className="page-head">
        <div><h1>Đánh giá mô hình</h1>
          <p>Bằng chứng cho các nhận định về mô hình: cùng dữ liệu, cùng cách chia theo tệp PCAP, cùng ngưỡng phân vị 95 trên lưu lượng bình thường của tập val, 3 seed, kiểm định Wilcoxon.</p></div>
      </div>
      {live && (
        <Panel title="Trên luồng giám sát 24 giờ" sub="Đối chiếu với nhãn đã gán lại của flow; chỉ dùng để đánh giá, hệ thống thật không có nhãn này">
          <section className="stats">
            <Stat label="Sự cố báo nhầm" value={pct(live.summary.false_24h / Math.max(1, live.summary.incidents_24h))}
              hint={`${live.summary.false_24h}/${live.summary.incidents_24h} sự cố từ đầu vòng phát lại`} />
            <Stat label="Chiến dịch phát hiện" value={`${live.summary.campaigns_found}/${live.summary.campaigns_done}`} hint="chiến dịch đã kết thúc" />
            <Stat label="Thời gian phát hiện" value={live.summary.ttd_median === null ? "–" : `${live.summary.ttd_median} phút`} hint="trung vị" />
            <Stat label="Ngưỡng gom sự cố" value={live.grouping ? `${live.grouping.min_alerts}${live.grouping.min_alerts_new ? ` / ${live.grouping.min_alerts_new}` : ""}` : "–"}
              hint={live.grouping ? `cảnh báo trong ${live.grouping.window} phút${live.grouping.min_alerts_new ? "; tầng 1 / tầng 2, 3" : ""}` : undefined} />
          </section>
        </Panel>)}

      <Panel title="Trên cùng một đợt tấn công" sub="Ba mô hình chấm chính các flow của kịch bản ở trang Diễn tập tấn công; flow chưa dùng khi huấn luyện">
        {cur ? <>
          <div className="toolbar wrap">
            {order.map((s) => (
              <button key={s.family} className={s.family === cur.family ? "primary" : ""} onClick={() => setPick(s.family)}>
                {ctx.famName(s.family)}{!s.known && " (bị giấu)"}
              </button>
            ))}
          </div>
          <p className="fine">{cur.known ? "Họ có trong tập huấn luyện." : `Họ bị giấu khi huấn luyện cả ba mô hình (OOD): ${ctx.attacks?.heldout}.`} Tệp PCAP gốc: {cur.file}.</p>
          <ScenarioCard ctx={ctx} s={cur} />
        </> : <p className="empty">Chưa có số liệu so sánh trên từng kịch bản.</p>}
      </Panel>

      {cmp ? <>
        <Panel title={cmp.indomain.title} sub={cmp.note}>
          <Table rows={cmp.indomain.rows} />
          {cmp.indomain.wins?.map((w) => (
            <p key={w.vs + w.metric} className="fine">HC-CLOSR so với {w.vs} ({w.metric}): hơn ở {w.win} họ, kém ở {w.loss} họ, Wilcoxon p = {num(w.p)}.</p>))}
        </Panel>
        {cmp.indomain_edge && (
          <Panel title={cmp.indomain_edge.title} sub="Trung bình theo họ, ± là độ lệch chuẩn giữa các seed">
            <Table rows={cmp.indomain_edge.rows} />
            {cmp.indomain_edge.wins?.map((w) => (
              <p key={w.vs + w.metric} className="fine">HC-CLOSR so với {w.vs} ({w.metric}): hơn ở {w.win} họ, kém ở {w.loss} họ, Wilcoxon p = {num(w.p)}.</p>))}
          </Panel>)}
        {cmp.cross.map((c) => (
          <Panel key={c.target} title={c.title} sub="Không hiệu chỉnh: dùng nguyên mô hình. Có hiệu chỉnh: dùng 10% phiên bình thường đầu tiên của mạng mới (thêm vào bộ nhớ KNN, hoặc tinh chỉnh encoder n bước), không dùng nhãn tấn công của mạng mới">
            <Table rows={c.zero} cal={c.cal} />
            {c.families && <>
              <h4>Tỉ lệ phát hiện theo họ ở mạng mới, có hiệu chỉnh</h4>
              <div className="scroll"><table className="table compact static">
                <thead><tr><th>Họ</th><th>Có ở mạng huấn luyện</th><th className="r">XGBoost</th><th className="r">CLOSR [16]</th><th className="r">HC-CLOSR</th></tr></thead>
                <tbody>{c.families.map((f) => (
                  <tr key={f.family}><td>{ctx.famName(f.family)}</td><td>{f.seen ? "Có" : "Không"}</td>
                    <td className="r mono">{pct(f.xgb)}</td><td className="r mono">{pct(f.closr)}</td><td className="r mono">{pct(f.hc)}</td></tr>))}</tbody>
              </table></div>
            </>}
          </Panel>
        ))}
        {cmp.ablation && (
          <Panel title="Ablation: từ mô hình gốc tới mô hình đề xuất" sub="Mỗi ô: AUROC / TPR tại ngưỡng, trung bình các lần chạy">
            <div className="scroll"><table className="table compact static">
              <thead><tr><th>Bước</th><th>Mô hình</th><th className="r">DataSense, giấu từng họ</th><th className="r">Sang mạng mới</th><th className="r">Sang mạng mới, có hiệu chỉnh</th></tr></thead>
              <tbody>{cmp.ablation.map((a) => (
                <tr key={a.model}><td>{a.step}</td><td>{a.model}</td>
                  {[a.ds, a.cross, a.cross_cal].map((v, k) => <td key={k} className="r mono">{v ? `${num(v[0])} / ${num(v[1])}` : "–"}</td>)}</tr>))}</tbody>
            </table></div>
          </Panel>
        )}
      </> : <Panel><p className="empty">Số liệu tổng hợp của thí nghiệm tuần 9 chưa có.</p></Panel>}
    </>
  );
}
