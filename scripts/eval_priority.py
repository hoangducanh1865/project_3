"""Đánh giá thứ tự ưu tiên xử lý sự cố (conf/policy.yaml, mục priority) trên luồng 24 giờ đã tính sẵn của web.

Mô phỏng một chuyên viên L1 xử lý lần lượt từng sự cố, mỗi sự cố mất `--svc` phút; khi rảnh, chọn sự cố tiếp theo
theo từng chiến lược. Nhãn đối chiếu (truth) chỉ dùng để chấm, không dùng để xếp hàng.

    python scripts/eval_priority.py --live web/public/live --out web/public/live/priority.json
"""
import argparse
import heapq
import json
import os
import statistics
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from src.policy import load, priority, queue_key  # noqa: E402

LEVEL = {"M4": 0, "M3": 1, "M2": 2, "M1": 3, "M0": 4}


def simulate(incs, key, svc):
    """-> thời gian chờ (phút) của từng sự cố, theo thứ tự của incs."""
    order = sorted(range(len(incs)), key=lambda i: incs[i]["opened"])
    wait, heap, k, t = [None] * len(incs), [], 0, 0.0
    while k < len(order) or heap:
        if not heap and incs[order[k]]["opened"] / 60 > t:
            t = incs[order[k]]["opened"] / 60
        while k < len(order) and incs[order[k]]["opened"] / 60 <= t:
            i = order[k]
            heapq.heappush(heap, (key(incs[i]), i))
            k += 1
        _, i = heapq.heappop(heap)
        wait[i] = t - incs[i]["opened"] / 60
        t += svc
    return wait


def summarize(incs, wait, sla):
    true = [w for w, i in zip(wait, incs) if i["truth"]]
    return {"true_median_wait": statistics.median(true), "true_within_15": sum(w <= 15 for w in true) / len(true),
            "true_within_60": sum(w <= 60 for w in true) / len(true),
            "within_sla": sum(w <= sla[i] for w, i in zip(wait, range(len(incs)))) / len(incs)}


def main(a):
    tl = json.load(open(f"{a.live}/timeline.json"))
    roles = {d["ip"]: d["role"] for d in json.load(open(f"{a.live}/sources.json"))["devices"]}
    incs = tl["incidents"]
    role_of = roles.get
    q = load()["priority"]
    pri = [priority(i, role_of)[0] for i in incs]
    sla = [q["sla_min"][p] for p in pri]

    def no_inventory(r):     # bỏ yếu tố nguồn ngoài danh mục: dùng vai trò giả "sensor" cho máy ngoài danh mục
        return r if (r is not None and r not in q["not_inventory"]) else "sensor"
    pri_b = [priority(i, lambda ip: no_inventory(role_of(ip)))[0] for i in incs]
    strategies = {
        "fifo": lambda i: i["opened"],
        "level": lambda i: (LEVEL[i["level"]], i["opened"]),
        "priority": lambda i: queue_key(i, role_of),
        "priority_no_inventory": lambda i: (priority(i, lambda ip: no_inventory(role_of(ip)))[0], -i["R"], -i["alerts"],
                                            i["opened"]),
    }
    buckets = {}
    for name, ps in (("priority", pri), ("priority_no_inventory", pri_b)):
        buckets[name] = {str(p): {"n": sum(x == p for x in ps),
                                  "true": sum(x == p and bool(i["truth"]) for x, i in zip(ps, incs))} for p in (1, 2, 3, 4)}
    sims = {}
    for svc in a.svc:
        sims[f"{svc:g}"] = {n: summarize(incs, simulate(incs, k, svc), sla) for n, k in strategies.items()}
    out = {"n": len(incs), "true": sum(bool(i["truth"]) for i in incs), "buckets": buckets, "sim": sims,
           "svc": a.svc, "sla_min": q["sla_min"]}
    json.dump(out, open(a.out, "w"), ensure_ascii=False, indent=1)
    print(json.dumps(out, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--live", default="web/public/live")
    ap.add_argument("--out", default="web/public/live/priority.json")
    ap.add_argument("--svc", type=float, nargs="+", default=[2.0, 3.0])
    main(ap.parse_args())
