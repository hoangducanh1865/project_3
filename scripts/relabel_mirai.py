"""Sửa nhãn Mirai trên tệp flow DataSense đã trích (không cần trích lại PCAP): áp src/datasense.mirai_bot_flows.

Flow đang mang nhãn benign trong tệp Mirai mà là bot dò telnet hoặc bot ngập lụt mục tiêu được đổi thành mirai,
cột rule ghi mirai_bot. Ghi tệp mới và bảng tóm tắt; tệp cũ giữ nguyên để so sánh.

    python scripts/relabel_mirai.py --flows datasense_flows.parquet --attacks attacks.csv --devices devices.csv \
        --out datasense_flows_v2.parquet --summary relabel_mirai.json
"""
import argparse
import json
import os
import sys

import numpy as np
import pandas as pd

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from src.datasense import SLACK_MS, mirai_bot_flows  # noqa: E402


def main(a):
    df = pd.read_parquet(a.flows)
    att = pd.read_csv(a.attacks).set_index("filename")
    dev = pd.read_csv(a.devices)
    ip = dict(zip(dev.device_name, dev.ip))
    before = df.label.value_counts().to_dict()
    changed, per_file = np.zeros(len(df), bool), {}
    for f in [f for f in df.file.unique() if "mirai" in f]:
        m = att.loc[f]
        idx = np.flatnonzero((df.file == f).to_numpy())
        d = df.iloc[idx]
        inwin = ((d.bidirectional_last_seen_ms >= m.start_timestamp - SLACK_MS)
                 & (d.bidirectional_first_seen_ms <= m.end_timestamp + SLACK_MS)).to_numpy()
        tgt = {ip[t] for t in str(m.attack_target).split("--") if t in ip}
        hit = mirai_bot_flows(d, f, tgt, dev, inwin) & (d.label == "benign").to_numpy()
        changed[idx[hit]] = True
        sub = d[hit]
        per_file[f] = {"changed": int(hit.sum()), "scan": int(sub.dst_port.isin((23, 2323)).sum()),
                       "flood": int((~sub.dst_port.isin((23, 2323))).sum()), "benign_left": int(((d.label == "benign").to_numpy() & ~hit).sum())}
    df.loc[changed, "label"] = "mirai"
    if "rule" in df:
        df.loc[changed, "rule"] = "mirai_bot"
    df.to_parquet(a.out, index=False)
    out = {"changed": int(changed.sum()), "before": before, "after": df.label.value_counts().to_dict(),
           "benign_share_changed": float(changed.sum() / before.get("benign", 1)), "files": per_file}
    json.dump(out, open(a.summary, "w"), ensure_ascii=False, indent=1)
    print({k: v for k, v in out.items() if k != "files"})


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    for k in ("flows", "attacks", "devices", "out", "summary"):
        ap.add_argument(f"--{k}", required=True)
    main(ap.parse_args())
