"""Số liệu cho hình minh hoạ bước thích nghi (tuần 11): huấn luyện HC-CLOSR trên mạng nguồn, chiếu t-SNE embedding của đầu
benign và điểm tấn công F của lưu lượng mạng đích, trước (chỉ thêm bộ nhớ) và sau khi tinh chỉnh encoder.

    python scripts/viz_adapt.py dataset=datasense protocol=cross protocol.target=edge protocol.calib=0.1 model=hc_closr seed=0 \
        +out=/content/viz_adapt.json +ft=50
"""
import json
import os
import sys

import numpy as np
import torch
from hydra import compose, initialize_config_dir

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from src.models import BUILDERS  # noqa: E402
from src.run import load_scenario  # noqa: E402


def pick(rng, idx, n):
    return rng.permutation(idx)[:n]


def main(overrides):
    with initialize_config_dir(version_base="1.3", config_dir=os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "conf"))):
        cfg = compose("config", overrides=overrides)
    out, n_ft = cfg.out, int(cfg.ft)
    dev = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    torch.manual_seed(cfg.seed); np.random.seed(cfg.seed)
    sp, _, _ = load_scenario(cfg)
    scorer = BUILDERS[cfg.model.kind](cfg, sp, dev)
    det = scorer.detector
    rng = np.random.default_rng(0)
    names = np.asarray(sp["ood_names"]).astype(str)
    src_b = sp["X_va"][sp["y_va"] == 0][:1500]
    tgt_b = sp["X_te"][pick(rng, np.arange(len(sp["X_te"])), 1500)]
    att_idx = np.concatenate([pick(rng, np.flatnonzero(names == c), 150) for c in np.unique(names)])
    tgt_a, att_names = sp["X_ood"][att_idx], names[att_idx]

    def snapshot(tag):
        X = np.concatenate([src_b, tgt_b, tgt_a])
        e = det.embed(X)[:, 0].cpu().numpy()
        from sklearn.manifold import TSNE
        z = TSNE(n_components=2, init="pca", perplexity=40, random_state=0).fit_transform(e)
        f_b, f_a = det.attack(sp["X_te"]), det.attack(sp["X_ood"])
        return {"tag": tag, "xy": np.round(z, 2).tolist(), "f_benign": np.round(f_b[:5000], 3).tolist(),
                "f_attack": np.round(f_a, 3).tolist(), "f_attack_names": names.tolist()}

    scorer.calibrate(sp["X_warm_a"], sp["X_warm_b"])
    snap = scorer.adapt.snapshot()
    res = {"groups": ["mạng nguồn, bình thường"] * len(src_b) + ["mạng đích, bình thường"] * len(tgt_b) + att_names.tolist(),
           "before": snapshot("chỉ thêm bộ nhớ")}
    scorer.adapt.restore(snap)
    scorer.adapt(sp["X_warm_a"], sp["X_warm_b"], n_ft)
    res["after"] = snapshot(f"tinh chỉnh {n_ft} bước")
    res["meta"] = {"src": cfg.dataset.name, "tgt": cfg.protocol.target, "seed": cfg.seed, "ft": n_ft}
    json.dump(res, open(out, "w"))
    print("xong", out)


if __name__ == "__main__":
    main(sys.argv[1:])
