"""Chọn ngưỡng gom cảnh báo thành sự cố (src/stream.py: WINDOW, MIN_ALERTS, MIN_RATE) trên luồng giả lập.

HC-CLOSR chấm từng flow một lần cho hai "ngày" mô phỏng khác hạt ngẫu nhiên (ngày A: chọn ngưỡng, ngày B: kiểm tra),
rồi gom lại với từng bộ ngưỡng. Chọn trên ngày A: bộ ngưỡng ít sự cố báo nhầm nhất trong các bộ giữ được số chiến dịch
và số họ tấn công phát hiện được ở mức cao nhất (một chiến dịch nhiều pha chỉ cần một pha bị bắt, nên phải xét cả số họ);
số liệu báo cáo lấy ở ngày B. Nhãn chỉ dùng để chấm.

    python scripts/eval_grouping.py --art <thư mục art3> --out <tệp json> [--minutes 1440]
"""
import argparse
import itertools
import json
import os
import statistics
import sys

import numpy as np
import torch

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import src.stream as S  # noqa: E402
from src.hc_detector import HCDetector  # noqa: E402
from src.simulator import Simulator  # noqa: E402

GRID = {"WINDOW": [3, 5, 10], "MIN_ALERTS": [5, 10, 20, 30, 50, 100], "MIN_RATE": [0.3, 0.5],
        "MIN_ALERTS_NEW": [None, 3, 5, 10]}     # None: một ngưỡng cho mọi tầng; số: ngưỡng riêng cho tầng 2, 3 (tuần 11)
KEYS = ("status", "L", "tier", "tactic", "family")


def score_day(det, sim_engine, minutes, offset):
    """-> danh sách theo phút: (flow rút gọn, kết quả rút gọn, chiến dịch bắt đầu, chiến dịch kết thúc)."""
    sim = {"count": 0, "next_start": 3, "active": None}
    out = []
    for minute in range(minutes):
        before = sim.get("active")
        X, flows, ended = sim_engine.tick(sim, minute, np.random.default_rng(offset + minute))
        started = None
        if sim.get("active") and not before:
            c = sim["active"]
            started = {k: c[k] for k in ("id", "name", "start", "scenario")}
        res = det.analyze(X) if len(X) else []
        flows = [{k: f[k] for k in ("src", "dst", "truth", "campaign")} for f in flows]
        res = [{k: r.get(k) for k in KEYS} for r in res]
        out.append((flows, res, started, {"id": ended["id"]} if ended else None))
        if minute % 120 == 0:
            print("ngày", offset, "phút", minute, flush=True)
    return out


def replay(day, impact, window, min_alerts, min_rate, min_new=None):
    S.WINDOW, S.MIN_ALERTS, S.MIN_RATE, S.MIN_ALERTS_NEW = window, min_alerts, min_rate, min_new
    state = {"series": [], "incidents": [], "recent": [], "campaigns": []}
    every = {}
    for minute, (flows, res, started, ended) in enumerate(day):
        if started:
            state["campaigns"].append(dict(started))
        S.step(state, flows, res, minute, impact, ended)
        for inc in state["incidents"]:
            every[inc["id"]] = inc
    incs = list(every.values())
    camps = [c for c in state["campaigns"] if c.get("end") is not None]
    found = [c for c in camps if c.get("detected") is not None]
    hours = len(day) / 60
    fams = {t for flows, _, _, _ in day for f in flows if (t := f["truth"])}
    seen = {t for i in incs for t in i["truth"]}
    return {"incidents": len(incs), "false": sum(not i["truth"] for i in incs),
            "false_per_day": sum(not i["truth"] for i in incs) / hours * 24,
            "campaigns": len(camps), "found": len(found),
            "ttd_median": statistics.median(c["detected"] - c["start"] for c in found) if found else None,
            "missed": sorted({c["scenario"] for c in camps if c.get("detected") is None}),
            "families": len(fams), "families_found": len(fams & seen), "families_missed": sorted(fams - seen),
            "true_incidents": sum(bool(i["truth"]) for i in incs)}


def main(a):
    torch.set_num_threads(a.threads)
    det = HCDetector.from_state(torch.load(f"{a.art}/hc_closr/model.pt", map_location="cpu", weights_only=False))
    pool = np.load(f"{a.art}/stream/pool.npz", allow_pickle=False)
    eng = Simulator(pool, json.load(open(f"{a.art}/stream/scenarios.json")))
    impact = det.info["impact"]
    days = {"A": score_day(det, eng, a.minutes, 0), "B": score_day(det, eng, a.minutes, 1_000_000)}
    rows = []
    for w, n, r, nn in itertools.product(*GRID.values()):
        if nn is not None and nn >= n:      # ngưỡng tầng mới phải thấp hơn ngưỡng chung
            continue
        row = {"WINDOW": w, "MIN_ALERTS": n, "MIN_RATE": r, "MIN_ALERTS_NEW": nn}
        for d, day in days.items():
            row[d] = replay(day, impact, w, n, r, nn)
        rows.append(row)
        print(w, n, r, nn, {d: (row[d]["found"], row[d]["campaigns"], row[d]["families_found"], row[d]["families"], row[d]["false"]) for d in days}, flush=True)
    # phải giữ được số chiến dịch và số họ tấn công phát hiện được như mức cao nhất của ngày A, rồi mới ít báo nhầm nhất
    best = max((x["A"]["found"], x["A"]["families_found"]) for x in rows)
    pick = min((x for x in rows if (x["A"]["found"], x["A"]["families_found"]) == best),
               key=lambda x: (x["A"]["false"], x["A"]["ttd_median"] or 0))
    flat = [x for x in rows if x["MIN_ALERTS_NEW"] is None]
    best_flat = max((x["A"]["found"], x["A"]["families_found"]) for x in flat)
    pick_flat = min((x for x in flat if (x["A"]["found"], x["A"]["families_found"]) == best_flat),
                    key=lambda x: (x["A"]["false"], x["A"]["ttd_median"] or 0))
    current = next(x for x in rows if (x["WINDOW"], x["MIN_ALERTS"], x["MIN_RATE"], x["MIN_ALERTS_NEW"]) == (5, 5, 0.3, None))
    json.dump({"grid": rows, "pick": pick, "pick_flat": pick_flat, "current": current, "minutes": a.minutes}, open(a.out, "w"),
              ensure_ascii=False, indent=1, default=float)
    for name, x in (("chọn", pick), ("một ngưỡng", pick_flat), ("tuần 5", current)):
        print(name, x["WINDOW"], x["MIN_ALERTS"], x["MIN_RATE"], x["MIN_ALERTS_NEW"], "ngày B", {k: x["B"][k] for k in ("found", "families_found", "false")})


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--art", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--minutes", type=int, default=1440)
    ap.add_argument("--threads", type=int, default=2)
    main(ap.parse_args())
