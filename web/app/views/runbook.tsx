"use client";

import { Download, Printer, WifiOff } from "lucide-react";
import type { Ctx } from "../ctx";
import { Panel } from "../ui";

/** Sổ tay khi hệ thống gián đoạn: đọc từ public/live/runbook.json, được service worker lưu sẵn để mở được khi mất mạng. */
export default function RunbookView({ ctx }: { ctx: Ctx }) {
  const rb = ctx.runbook;
  if (!rb) return <p className="empty">Đang tải...</p>;
  const text = () => [`SỔ TAY KHI HỆ THỐNG GIÁM SÁT GIÁN ĐOẠN (cập nhật ${rb.updated})`, "",
    ...rb.sections.flatMap((s) => [s.title, `Người thực hiện: ${s.who}`, ...s.steps.map((x) => `- ${x}`),
      ...(s.cmds ? ["", ...s.cmds] : []), ""])].join("\n");
  const download = () => {
    const url = URL.createObjectURL(new Blob([text()], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = "so_tay_gian_doan.txt"; a.click(); URL.revokeObjectURL(url);
  };
  return (
    <>
      <div className="page-head">
        <div><h1>Khi hệ thống gián đoạn</h1>
          <p>Việc cần làm khi trang web hoặc bộ phát hiện không hoạt động, để việc phòng thủ không phụ thuộc vào hệ thống. Bản in nên để sẵn ở vị trí trực ca.</p></div>
        <div className="toolbar">
          <button onClick={download}><Download size={14} aria-hidden="true" /> Tải bản văn bản</button>
          <button onClick={() => window.print()}><Printer size={14} aria-hidden="true" /> In</button>
        </div>
      </div>
      <Panel>
        <p className="perm"><WifiOff size={14} aria-hidden="true" /> {ctx.offline
          ? "Đang mất kết nối máy chủ: trang này là bản lưu trên trình duyệt."
          : "Trình duyệt đã lưu sẵn trang này. Nếu máy chủ không trả lời, trang vẫn mở được ở lần sau."}</p>
      </Panel>
      <div className="runbook">
        {rb.sections.map((s) => (
          <Panel key={s.id} title={s.title} sub={`Người thực hiện: ${s.who}`} id={s.id}>
            <ol className="list">{s.steps.map((x) => <li key={x}>{x}</li>)}</ol>
            {s.cmds && <pre className="code block">{s.cmds.join("\n")}</pre>}
          </Panel>
        ))}
      </div>
    </>
  );
}
