"""Gom kết quả thí nghiệm tuần 9 thành bảng so sánh cho web (compare.json) và số liệu đầy đủ cho báo cáo.

Độ đo chính là điểm tấn công (atk_*): AUROC, TPR và FPR tại ngưỡng phân vị 95 của lưu lượng bình thường ở val.
Mỗi mô hình: trung bình theo họ (hoặc theo kịch bản) trong từng seed, rồi trung bình và độ lệch chuẩn qua các seed.
So sánh hai mô hình: kiểm định dấu hạng Wilcoxon chính xác trên các họ (Demšar 2006), mỗi họ lấy trung bình các seed chung.

    python scripts/build_compare.py --roots <thư mục result.json> ... --web web/public/live/compare.json --full <tệp>
"""
import argparse
import glob
import json
import os
import statistics
from collections import defaultdict

NAMES = {"xgboost": "XGBoost", "iforest": "Isolation Forest", "raw_knn": "KNN trên đặc trưng", "closr": "CLOSR [16] (gốc)",
         "closr_knn": "CLOSR + KNN, điểm F", "hc_closr": "HC-CLOSR", "hc_closr_log": "HC-CLOSR + log1p",
         "xgboost_rt": "XGBoost, huấn luyện lại", "hc_closr_rt": "HC-CLOSR, huấn luyện lại"}
ORDER = list(NAMES)
CHAIN = [("Mô hình gốc", "closr"), ("+ KNN tới benign, điểm F", "closr_knn"), ("+ đầu chiến thuật (HC-CLOSR)", "hc_closr"),
         ("+ log1p đặc trưng", "hc_closr_log"), ("HC-CLOSR, tinh chỉnh encoder 50 bước khi vào mạng mới", "hc_closr_ft50")]
PAIRS = [("hc_closr", "xgboost"), ("hc_closr", "closr"), ("closr_knn", "closr"), ("hc_closr", "closr_knn"),
         ("hc_closr_log", "hc_closr"), ("hc_closr_log", "xgboost")]
DATASENSE = ["host_discovery", "port_scan", "os_scan", "vuln_scan", "ssh_bruteforce", "telnet_bruteforce", "web_attack",
             "arp_spoofing", "impersonation", "ip_spoofing", "mirai", "syn_flood", "land_flood", "tcp_flood",
             "udp_flood", "icmp_flood", "http_flood", "mqtt_flood", "slowloris"]


def wilcoxon(d):
    """Kiểm định dấu hạng Wilcoxon hai phía, chính xác: bỏ chênh lệch 0, hạng trung bình khi trùng."""
    d = [x for x in d if abs(x) > 1e-12]
    n = len(d)
    if not n:
        return 1.0
    order = sorted(range(n), key=lambda i: abs(d[i]))
    rank, i = [0.0] * n, 0
    while i < n:
        j = i
        while j + 1 < n and abs(abs(d[order[j + 1]]) - abs(d[order[i]])) < 1e-12:
            j += 1
        for k in range(i, j + 1):
            rank[order[k]] = (i + j) / 2 + 1
        i = j + 1
    r2 = [round(2 * r) for r in rank]
    w = sum(r for r, x in zip(r2, d) if x > 0)
    dist = {0: 1}
    for r in r2:
        nd = dict(dist)
        for s, c in dist.items():
            nd[s + r] = nd.get(s + r, 0) + c
        dist = nd
    mid = sum(r2) / 2
    return min(1.0, sum(c for s, c in dist.items() if abs(s - mid) >= abs(w - mid) - 1e-9) / 2 ** n)


def mean(x):
    return sum(x) / len(x) if x else None


def sd(x):
    return statistics.stdev(x) if len(x) > 1 else 0.0


def load(roots):
    """-> danh sách result.json; mô hình huấn luyện lại có thêm hậu tố _rt, tinh chỉnh encoder n bước có hậu tố _ftn.
    Bỏ lần chạy trùng (cùng tham số)."""
    seen, out = set(), []
    for root in roots:
        for p in glob.glob(f"{root}/**/result.json", recursive=True):
            r = json.load(open(p))
            m = r["model"] + ("_rt" if r.get("calib_train") else "")
            key = (r["dataset"], r["protocol"], r.get("heldout"), r.get("target"), m, r["seed"])
            if key not in seen:
                seen.add(key)
                r["m"] = m
                out.append(r)
            # mỗi mức tinh chỉnh là một dòng riêng, khoá riêng: lần chạy gốc trùng với lần chạy cũ vẫn được tách
            for n, cal in (r.get("ft") or {}).items():
                mf = f"{m}_ft{n}"
                kf = key[:4] + (mf, r["seed"])
                if kf in seen:
                    continue
                seen.add(kf)
                if mf not in NAMES:
                    NAMES[mf] = f"{NAMES[r['model']]}, tinh chỉnh encoder {n} bước"
                    ORDER.append(mf)
                out.append({**{k: v for k, v in r.items() if not k.startswith("cal_") and k != "ft"}, **cal, "m": mf})
    return out


def heldout_table(R, dataset):
    """Giấu từng họ trên một bộ dữ liệu. -> (bảng mô hình, giá trị theo họ {m: {họ: (auroc, tpr, fpr) trung bình seed}})."""
    by = defaultdict(lambda: defaultdict(dict))      # m -> seed -> họ -> (auroc, tpr, fpr)
    for r in R:
        if r["dataset"] == dataset and r["protocol"] == "heldout":
            by[r["m"]][r["seed"]][r["heldout"]] = (r["atk_auroc"], r["atk_det_rate"], r["atk_fpr_thr"])
    rows, fam = [], {}
    for m in ORDER:
        if m not in by:
            continue
        seeds = sorted(by[m])
        per_seed = [[mean([v[i] for v in by[m][s].values()]) for i in range(3)] for s in seeds]
        rows.append({"model": m, "name": NAMES[m], "auroc": mean([p[0] for p in per_seed]), "tpr": mean([p[1] for p in per_seed]),
                     "fpr": mean([p[2] for p in per_seed]), "sd_auroc": sd([p[0] for p in per_seed]),
                     "sd_tpr": sd([p[1] for p in per_seed]), "n": sum(len(by[m][s]) for s in seeds), "seeds": seeds,
                     "fams": len({f for s in seeds for f in by[m][s]})})
        fams = {f for s in seeds for f in by[m][s]}
        fam[m] = {f: [mean([by[m][s][f][i] for s in seeds if f in by[m][s]]) for i in range(3)] for f in fams}
    return rows, fam, by


def compare_pairs(by):
    """Wilcoxon trên các họ, mỗi họ lấy trung bình các seed mà cả hai mô hình đều có."""
    out = []
    for a, b in PAIRS:
        if a not in by or b not in by:
            continue
        for i, metric in ((0, "AUROC"), (1, "TPR")):
            d, wins = [], []
            for f in sorted({f for s in by[a] for f in by[a][s]}):
                ss = [s for s in by[a] if f in by[a][s] and s in by[b] and f in by[b][s]]
                if not ss:
                    continue
                x = mean([by[a][s][f][i] for s in ss]) - mean([by[b][s][f][i] for s in ss])
                d.append(x)
                wins.append((f, x))
            if not d:
                continue
            wins.sort(key=lambda t: -t[1])
            out.append({"a": a, "vs": NAMES[b], "b": b, "metric": metric, "win": sum(x > 1e-12 for x in d),
                        "loss": sum(x < -1e-12 for x in d), "n": len(d), "p": wilcoxon(d), "mean_diff": mean(d),
                        "top_win": wins[:3], "top_loss": wins[::-1][:3]})
    return out


def cross_tables(R, src, tgt):
    """Chéo tập dữ liệu: không hiệu chỉnh (atk_*) và có hiệu chỉnh (cal_atk_*)."""
    by = defaultdict(list)
    for r in R:
        if r["protocol"] == "cross" and r["dataset"] == src and r.get("target") == tgt:
            by[r["m"]].append(r)
    zero, cal, fams, tiers = [], [], {}, {}
    for m in ORDER:
        rs = by.get(m)
        if not rs:
            continue
        def row(pre):
            a = [r[f"{pre}atk_auroc"] for r in rs if f"{pre}atk_auroc" in r]
            t = [r[f"{pre}atk_det_rate"] for r in rs if f"{pre}atk_det_rate" in r]
            f = [r[f"{pre}atk_fpr_thr"] for r in rs if f"{pre}atk_fpr_thr" in r]
            return {"model": m, "name": NAMES[m], "auroc": mean(a), "tpr": mean(t), "fpr": mean(f), "sd_auroc": sd(a),
                    "sd_tpr": sd(t), "n": len(a)} if a else None
        if not m.endswith("_rt") and "_ft" not in m and row(""):
            zero.append(row(""))
        if row("cal_"):
            cal.append(row("cal_"))
        for pre in ("", "cal_"):
            rec = defaultdict(list)
            for r in rs:
                for c, v in (r.get(f"{pre}atk_recall_by_class") or {}).items():
                    rec[c].append(v)
            fams[(m, pre)] = {c: mean(v) for c, v in rec.items()}
        tb = defaultdict(list)
        for r in rs:
            for c, v in (r.get("ood_tier_by_class") or {}).items():
                tb[c].append(v)
        if tb:
            tiers[m] = {c: [mean([x[k] for x in v]) for k in range(3)] for c, v in tb.items()}
    return zero, cal, fams, tiers


def main(a):
    R = load(a.roots)
    print(len(R), "lần chạy")
    ds_rows, ds_fam, ds_by = heldout_table(R, "datasense")
    edge_rows, edge_fam, edge_by = heldout_table(R, "edge")
    full = {"datasense": {"rows": ds_rows, "fam": ds_fam, "wilcoxon": compare_pairs(ds_by)},
            "edge": {"rows": edge_rows, "fam": edge_fam, "wilcoxon": compare_pairs(edge_by)}, "cross": {}}
    web = {"generated": a.stamp,
           "note": f"DataSense, giấu lần lượt từng họ trong {len(DATASENSE)} họ, chia theo tệp PCAP; "
                   "trung bình theo họ, ± là độ lệch chuẩn giữa các seed",
           "indomain": {"title": "Cùng mạng: DataSense, họ tấn công chưa thấy khi huấn luyện",
                        "rows": [r for r in ds_rows if r["model"] in ORDER],
                        "wins": [{"vs": w["vs"], "metric": w["metric"], "win": w["win"], "loss": w["loss"], "p": w["p"]}
                                 for w in full["datasense"]["wilcoxon"] if w["a"] == "hc_closr" and w["b"] in ("xgboost", "closr")]},
           "cross": []}
    if edge_rows:
        web["indomain_edge"] = {"title": "Cùng mạng: Edge-IIoTset, họ tấn công chưa thấy khi huấn luyện",
                                "rows": [r for r in edge_rows if r["model"] in ORDER],
                                "wins": [{"vs": w["vs"], "metric": w["metric"], "win": w["win"], "loss": w["loss"], "p": w["p"]}
                                         for w in full["edge"]["wilcoxon"] if w["a"] == "hc_closr" and w["b"] in ("xgboost", "closr")]}
    for src, tgt in (("datasense", "edge"), ("edge", "datasense")):
        zero, cal, fams, tiers = cross_tables(R, src, tgt)
        if not zero:
            continue
        full["cross"][f"{src}>{tgt}"] = {"zero": zero, "cal": cal, "fams": {f"{m}|{p}": v for (m, p), v in fams.items()},
                                         "tiers": tiers}
        name = {"datasense": "DataSense", "edge": "Edge-IIoTset"}
        seen_src = set(DATASENSE) if src == "datasense" else set(json.load(open(a.edge_fams)) if a.edge_fams else [])
        fam_rows = []
        for c in sorted(fams.get(("hc_closr", "cal_"), {})):
            fam_rows.append({"family": c, "seen": c in seen_src, "hc": fams[("hc_closr", "cal_")].get(c),
                             "xgb": fams.get(("xgboost", "cal_"), {}).get(c), "closr": fams.get(("closr", "cal_"), {}).get(c)})
        web["cross"].append({"title": f"Sang mạng mới: huấn luyện trên {name[src]}, kiểm tra trên {name[tgt]}",
                             "target": tgt, "zero": zero, "cal": cal, "families": fam_rows})
    ab = []
    c0 = full["cross"].get("datasense>edge", {})
    for step, m in CHAIN:
        d = next((r for r in ds_rows if r["model"] == m), None)
        z = next((r for r in c0.get("zero", []) if r["model"] == m), None)
        c = next((r for r in c0.get("cal", []) if r["model"] == m), None)
        if m not in NAMES:
            continue
        ab.append({"step": step, "model": NAMES[m], "ds": [d["auroc"], d["tpr"]] if d else None,
                   "cross": [z["auroc"], z["tpr"]] if z else None, "cross_cal": [c["auroc"], c["tpr"]] if c else None})
    web["ablation"] = ab
    full["ablation"] = ab
    if a.web:
        json.dump(web, open(a.web, "w"), ensure_ascii=False, indent=1, default=float)
    if a.full:
        os.makedirs(os.path.dirname(a.full), exist_ok=True)
        json.dump(full, open(a.full, "w"), ensure_ascii=False, indent=1, default=float)
    for r in ds_rows:
        print("datasense", r["model"], round(r["auroc"], 3), round(r["tpr"], 3), round(r["fpr"], 3), r["n"], r["seeds"])
    for k, v in full["cross"].items():
        for z in v["zero"]:
            c = next((x for x in v["cal"] if x["model"] == z["model"]), {})
            print(k, z["model"], round(z["auroc"], 3), round(z["tpr"], 3), round(z["fpr"], 3), "| cal",
                  *(round(c.get(x, 0) or 0, 3) for x in ("auroc", "tpr", "fpr")))
        for c in v["cal"]:
            if c["model"].endswith("_rt") or "_ft" in c["model"]:
                print(k, c["model"], "| cal", round(c["auroc"], 3), round(c["tpr"], 3), round(c["fpr"], 3))
    for w in full["datasense"]["wilcoxon"]:
        print(w["a"], "vs", w["b"], w["metric"], w["win"], w["loss"], round(w["p"], 3))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--roots", nargs="+", required=True)
    ap.add_argument("--web")
    ap.add_argument("--full")
    ap.add_argument("--edge-fams", help="JSON danh sách họ của Edge-IIoTset có trong tập huấn luyện, khi src là edge")
    ap.add_argument("--stamp", default="")
    main(ap.parse_args())
