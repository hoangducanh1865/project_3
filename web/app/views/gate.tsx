"use client";

import { ClipboardCheck, Inbox, ShieldCheck } from "lucide-react";
import type { Policy, Role } from "../lib";

/** Vào ca: chọn vai trò. Mỗi vai trò có bộ trang và quyền riêng (conf/policy.yaml: roles, duties, levels). */
export default function Gate({ policy, onPick }: { policy: Policy | null; onPick: (r: Role) => void }) {
  const cards: [Role, typeof Inbox, string, string][] = [
    ["analyst", Inbox, "Hàng đợi L1", "Xử lý sự cố theo thứ tự ưu tiên, duyệt M2 và M3"],
    ["lead", ClipboardCheck, "Bàn trưởng ca", "Duyệt M4 và sự cố L1 chuyển lên, rà soát AI, chỉnh cấu hình"],
  ];
  return (
    <div className="gate">
      <div className="gate-box">
        <div className="brand dark"><span className="mark"><ShieldCheck size={18} aria-hidden="true" /></span>
          <div><strong>IIoT SOC</strong><small>HC-CLOSR · DataSense 2025</small></div></div>
        <h1>Vào ca trực</h1>
        <p>Chọn vai trò. Bản demo không có mật khẩu; ở hệ thống thật, vai trò lấy từ tài khoản đăng nhập.</p>
        <div className="gate-grid">
          {cards.map(([r, Icon, page, sum]) => (
            <button key={r} className="gate-card" onClick={() => onPick(r)}>
              <span className="gate-title"><Icon size={18} aria-hidden="true" /> {policy?.roles[r].name ?? r}</span>
              <span className="gate-sub">Trang chính: {page}. {sum}.</span>
              <ul>{(policy?.duties[r as "analyst" | "lead"] ?? []).map((d) => <li key={d}>{d}</li>)}</ul>
            </button>
          ))}
        </div>
        <p className="fine">Quyền duyệt theo mức ứng phó: L1 duyệt M2, M3; M4 khó đảo ngược nên chỉ L2 duyệt. Trợ lý AI chỉ đề xuất.</p>
      </div>
    </div>
  );
}
