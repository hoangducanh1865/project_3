"""Đánh giá quy tắc kết nối thất bại lặp lại (src/context.py) trên Edge-IIoTset và DataSense.

Mỗi ngưỡng: tỉ lệ flow tấn công của từng họ nằm trong cửa sổ bị cảnh báo; số cửa sổ và tỉ lệ flow bình thường bị cảnh
báo. Với DataSense, tách riêng các cửa sổ "bình thường" là máy trong mạng dò cổng telnet (23, 2323) trong tệp Mirai: đó là
hành vi lây lan của Mirai mà quy tắc gán nhãn lại (theo máy tấn công) không gán.

    python scripts/connection_attempts.py --edge <edge_flows.parquet> --edge-report <edge_report.json> \
        --datasense <datasense_flows.parquet> --relabel <relabel_all.csv> --out <tệp json>
"""
import argparse
import json
import os
import sys

import numpy as np
import pandas as pd

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from src.context import WINDOW_MS, attempt_windows, failed_tcp  # noqa: E402

COLS = ["src_ip", "dst_ip", "dst_port", "protocol", "bidirectional_first_seen_ms", "bidirectional_last_seen_ms",
        "bidirectional_packets", "bidirectional_rst_packets", "label", "file"]
THRESHOLDS = [5, 10, 20, 30, 50]
MIRAI_PORTS = (23, 2323)


def evaluate(df, weight, mirai_split=False):
    w = attempt_windows(df, weight=weight)
    lab = df["label"].to_numpy()
    ben = lab == "benign"
    # thời lượng quan sát: số cửa sổ 10 phút (theo tệp) có lưu lượng bình thường; tệp có thể ghi gián đoạn nhiều ngày,
    # và có mốc thời gian lỗi (tràn số) nên không lấy hiệu đầu cuối
    t = df.loc[ben, ["file", "bidirectional_first_seen_ms"]]
    t = t[t["bidirectional_first_seen_ms"] < 1e13]
    hours = t.assign(w=t["bidirectional_first_seen_ms"] // WINDOW_MS).groupby(["file", "w"]).ngroups / 6
    files = df["file"].to_numpy()
    sus = np.zeros(len(df), bool)
    if mirai_split:   # flow lây lan Mirai đang mang nhãn benign
        sus = ben & df["file"].str.contains("mirai").to_numpy() & df["dst_port"].isin(MIRAI_PORTS).to_numpy()
    out = {"benign_hours": hours, "failed_share": {c: float(failed_tcp(df[lab == c]).mean()) for c in np.unique(lab)},
           "by_threshold": {}}
    for thr in THRESHOLDS:
        hit = w[w["n"] >= thr]
        flag = np.zeros(len(df), bool)
        for idx in hit["flows"]:
            flag[idx] = True
        rec = {c: float(flag[lab == c].mean()) for c in np.unique(lab) if c != "benign"}
        bw = hit[hit["label"] == "benign"]
        row = {"recall": rec, "benign_windows": int(len(bw)), "benign_pairs": int(bw.groupby(["src_ip", "dst_ip", "dst_port"]).ngroups),
               "benign_flow_rate": float(np.average(flag[ben], weights=weight[ben])),
               "benign_flow_rate_other": float(np.average(flag[ben & ~sus], weights=weight[ben & ~sus]))}
        if mirai_split:
            fi = np.array([files[i[0]] for i in bw["flows"]]) if len(bw) else np.array([])
            mir = np.array([("mirai" in f) for f in fi], bool) & bw["dst_port"].isin(MIRAI_PORTS).to_numpy()
            row["benign_windows_mirai_telnet"] = int(mir.sum())
            rest = bw[~mir] if len(bw) else bw
            row["benign_windows_other"] = int(len(rest))
            row["benign_pairs_other"] = int(rest.groupby(["src_ip", "dst_ip", "dst_port"]).ngroups) if len(rest) else 0
            row["other_examples"] = rest.sort_values("n", ascending=False).head(5)[
                ["src_ip", "dst_ip", "dst_port", "n"]].to_dict("records")
        out["by_threshold"][str(thr)] = row
    return out


def main(a):
    res = {}
    E = pd.read_parquet(a.edge, columns=COLS)
    tot = {f["file"]: f["flows"] for f in json.load(open(a.edge_report))["files"]}
    kept = E.groupby("file").size()
    ratio = {k: v / tot[k.split("_", 1)[1]] for k, v in kept.items()}
    res["edge"] = evaluate(E, 1 / E["file"].map(ratio).to_numpy())
    D = pd.read_parquet(a.datasense, columns=COLS)
    R = pd.read_csv(a.relabel)
    tot = R.groupby(["file", "label"]).n.sum()
    kept = D.groupby(["file", "label"]).size()
    wt = (tot / kept).reindex(kept.index).fillna(1).clip(lower=1)
    res["datasense"] = evaluate(D, wt.reindex(pd.MultiIndex.from_arrays([D["file"], D["label"]])).to_numpy(),
                                mirai_split=True)
    # flow lây lan Mirai đang mang nhãn benign: máy trong mạng gửi tới cổng telnet trong tệp Mirai
    sus = (D["label"] == "benign") & D["file"].str.contains("mirai") & D["dst_port"].isin(MIRAI_PORTS)
    res["datasense"]["mirai_telnet_benign_flows"] = {"n": int(sus.sum()), "sources": D.loc[sus, "src_ip"].value_counts().head(5).to_dict(),
                                                     "files": int(D.loc[sus, "file"].nunique())}
    json.dump(res, open(a.out, "w"), ensure_ascii=False, indent=1, default=float)
    for name, r in res.items():
        print("==", name, "giờ benign", round(r["benign_hours"], 1))
        for thr, row in r["by_threshold"].items():
            print(thr, {k: round(v, 2) for k, v in row["recall"].items()}, "| cửa sổ benign", row["benign_windows"],
                  row.get("benign_windows_other", ""), "| tỉ lệ flow benign", round(row["benign_flow_rate"], 5),
                  round(row["benign_flow_rate_other"], 5))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    for k in ("edge", "edge-report", "datasense", "relabel", "out"):
        ap.add_argument(f"--{k}", required=True)
    main(ap.parse_args())
