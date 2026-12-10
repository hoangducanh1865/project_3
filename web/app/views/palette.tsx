"use client";

import { Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Ctx, Page } from "../ctx";
import { ago } from "../lib";
import { LevelBadge } from "../ui";

type Item = { key: string; group: string; label: string; sub?: string; level?: string; run: () => void };

/** Tìm nhanh (Ctrl+K hoặc ⌘K): sự cố theo IP, thiết bị, họ tấn công; thiết bị; trang. Mũi tên chọn, Enter mở. */
export default function Palette({ ctx, pages, open, setOpen }: {
  ctx: Ctx; pages: [Page, string][]; open: boolean; setOpen: (v: boolean) => void;
}) {
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setOpen(!open); }
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, setOpen]);
  useEffect(() => { if (open) { setQ(""); setAt(0); setTimeout(() => input.current?.focus(), 0); } }, [open]);
  const items = useMemo<Item[]>(() => {
    const t = q.trim().toLowerCase();
    const close = () => setOpen(false);
    const inc = ctx.incidents.filter((i) => !t || `${i.src} ${i.dst} ${ctx.nameOf(i.src)} ${ctx.nameOf(i.dst)} ${ctx.title(i)} ${i.level}`
      .toLowerCase().includes(t)).slice(0, t ? 8 : 4)
      .map((i) => ({ key: `i${i.id}`, group: "Sự cố", label: ctx.title(i), level: i.level,
        sub: `${i.src} → ${i.dst} · ${ago(i.opened, ctx.now)}`, run: () => { ctx.goIncident(i.id); close(); } }));
    const dev = (ctx.sources?.devices ?? []).filter((d) => t && `${d.ip} ${d.device_name} ${d.role}`.toLowerCase().includes(t)).slice(0, 5)
      .map((d) => ({ key: `d${d.ip}`, group: "Thiết bị", label: `${d.device_name}`, sub: `${d.ip} · ${d.role}`,
        run: () => { ctx.setDevice(d.ip); close(); } }));
    const pg = pages.filter(([, l]) => !t || l.toLowerCase().includes(t))
      .map(([k, l]) => ({ key: `p${k}`, group: "Trang", label: l, run: () => { ctx.go(k); close(); } }));
    return [...inc, ...dev, ...pg];
  }, [q, ctx, pages, setOpen]);
  if (!open) return null;
  const pick = items[Math.min(at, items.length - 1)];
  return (
    <div className="palette-wrap" onClick={() => setOpen(false)}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Tìm nhanh" onClick={(e) => e.stopPropagation()}>
        <div className="pin"><Search size={16} aria-hidden="true" />
          <input ref={input} value={q} placeholder="Tìm sự cố, IP, thiết bị, trang..." aria-label="Tìm nhanh"
            onChange={(e) => { setQ(e.target.value); setAt(0); }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") { e.preventDefault(); setAt((at + 1) % Math.max(1, items.length)); }
              if (e.key === "ArrowUp") { e.preventDefault(); setAt((at - 1 + items.length) % Math.max(1, items.length)); }
              if (e.key === "Enter" && pick) pick.run();
            }} />
          <kbd>Esc</kbd></div>
        <ul role="listbox">
          {items.map((x, k) => (
            <li key={x.key}>
              {(k === 0 || items[k - 1].group !== x.group) && <div className="grp">{x.group}</div>}
              <button role="option" aria-selected={x === pick} onMouseEnter={() => setAt(k)} onClick={x.run}>
                {x.level && <LevelBadge level={x.level} />}<span>{x.label}</span>{x.sub && <small>{x.sub}</small>}
              </button>
            </li>))}
          {items.length === 0 && <li className="empty">Không tìm thấy.</li>}
        </ul>
      </div>
    </div>
  );
}
