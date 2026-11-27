"""Bằng chứng về phân phối của đặc trưng flow, dùng để kiểm tra mô hình có hợp với dữ liệu không.

Trên lưu lượng bình thường của hai mạng (mặc định DataSense là nguồn, Edge-IIoTset là đích), cùng các cột chung:
- skew: độ lệch phân phối của từng đặc trưng ở mạng nguồn, trước và sau log1p. |skew| > 2 là đuôi dài.
- out3: tỉ lệ giá trị của mạng đích nằm ngoài ±3 độ lệch chuẩn sau khi chuẩn hoá theo mạng nguồn.
- dom: trung bình qua các flow của tỉ lệ đóng góp của đặc trưng lớn nhất vào bình phương khoảng cách tới gốc
  (sau chuẩn hoá z). Gần 1 nghĩa là khoảng cách Euclid, cũng là đầu vào của mạng nơ-ron, bị một đặc trưng chi phối.
- ks: thống kê Kolmogorov-Smirnov giữa hai mạng, không đổi qua biến đổi đơn điệu như log1p.

    python scripts/data_shift.py --src datasense --tgt edge --out $OUT_ROOT/data_shift.json
"""
import argparse
import json
import os
import sys

import numpy as np
from omegaconf import OmegaConf
from scipy.stats import ks_2samp, skew

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from src.data import _norm, load_columns, load_csv, slog  # noqa: E402

ROOT = os.path.join(os.path.dirname(__file__), "..")


def benign(name, n, rng):
    ds = OmegaConf.load(os.path.join(ROOT, "conf", "dataset", f"{name}.yaml"))
    X, y = load_csv(ds)
    cols, _ = load_columns(ds)
    idx = np.flatnonzero(np.array([_norm(v) == _norm(ds.benign) for v in y]))
    return X[rng.permutation(idx)[:n]].astype(np.float64), cols


def stats(S, T):
    mu, sd = S.mean(0), S.std(0) + 1e-12
    zs, zt = (S - mu) / sd, (T - mu) / sd
    sq = zt ** 2
    return {"skew_abs_median": float(np.median(np.abs(skew(S, axis=0)))),
            "skew_gt2": float((np.abs(skew(S, axis=0)) > 2).mean()),
            "out3_target": float((np.abs(zt) > 3).mean()), "out3_source": float((np.abs(zs) > 3).mean()),
            "dom_target": float(np.mean(sq.max(1) / (sq.sum(1) + 1e-12))),
            "zmax_median_target": float(np.median(np.abs(zt).max(1)))}


def main(a):
    rng = np.random.default_rng(0)
    S, cs = benign(a.src, a.n, rng)
    T, ct = benign(a.tgt, a.n, rng)
    common = [c for c in cs if c in ct]
    S, T = S[:, [cs.index(c) for c in common]], T[:, [ct.index(c) for c in common]]
    keep = (S.std(0) > 0) & (T.std(0) > 0)
    S, T, common = S[:, keep], T[:, keep], [c for c, k in zip(common, keep) if k]
    ks = np.array([ks_2samp(S[:, j], T[:, j]).statistic for j in range(S.shape[1])])
    sk = np.abs(skew(S, axis=0))
    out = {"src": a.src, "tgt": a.tgt, "n": [len(S), len(T)], "features": len(common),
           "raw": stats(S, T), "log1p": stats(slog(S).astype(np.float64), slog(T).astype(np.float64)),
           "ks_median": float(np.median(ks)), "ks_gt05": float((ks > 0.5).mean()),
           "top_ks": sorted(zip(common, ks.round(3).tolist()), key=lambda t: -t[1])[:8],
           "top_skew": sorted(zip(common, sk.round(1).tolist()), key=lambda t: -t[1])[:8]}
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    json.dump(out, open(a.out, "w"), ensure_ascii=False, indent=1)
    print(json.dumps(out, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", default="datasense")
    ap.add_argument("--tgt", default="edge")
    ap.add_argument("--n", type=int, default=50000)
    ap.add_argument("--out", required=True)
    main(ap.parse_args())
