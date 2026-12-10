"""Kiểm tra src/fast_loss.py cho cùng giá trị và gradient với CLOSRLoss của mã gốc, rồi đo thời gian một bước.

    CLOSR_DIR=third_party/CLOSR python scripts/check_fast_loss.py [--device cuda]
"""
import argparse
import os
import sys
import time

import torch

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from src.common import use_closr_repo  # noqa: E402
from src.fast_loss import FastCLOSRLoss  # noqa: E402


def compare(B, C, D, dev, seed, balanced=True):
    use_closr_repo()
    from losses.closr_loss import CLOSRLoss
    g = torch.Generator().manual_seed(seed)
    x = torch.randn(B, C, D, generator=g).to(dev)
    y = (torch.arange(B) % C if balanced else torch.randint(0, max(1, C - 2), (B,), generator=g)).to(dev)
    out = []
    for loss in (CLOSRLoss(m=1.0, squared=True, n_classes=C), FastCLOSRLoss(m=1.0, n_classes=C)):
        xi = x.clone().requires_grad_(True)
        v = loss(x=xi, y=y)
        v.backward()
        out.append((v.detach(), xi.grad.detach()))
    (v0, g0), (v1, g1) = out
    return float(v0), float(v1), float((g0 - g1).abs().max()), float(g0.abs().max())


def timing(B, C, D, dev, steps=10):
    use_closr_repo()
    from losses.closr_loss import CLOSRLoss
    x = torch.randn(B, C, D, device=dev, requires_grad=True)
    y = torch.arange(B, device=dev) % C
    res = {}
    for name, loss in (("gốc", CLOSRLoss(m=1.0, squared=True, n_classes=C)), ("gọn", FastCLOSRLoss(m=1.0))):
        for i in range(steps + 2):
            if i == 2:
                if dev.type == "cuda":
                    torch.cuda.synchronize()
                t0 = time.time()
            loss(x=x, y=y).backward()
        if dev.type == "cuda":
            torch.cuda.synchronize()
        res[name] = (time.time() - t0) / steps
    return res


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--device", default="cpu")
    a = ap.parse_args()
    dev = torch.device(a.device)
    torch.backends.cuda.matmul.allow_tf32 = False      # so sánh ở fp32 thuần
    ok = True
    for B, C, D, bal in ((64, 4, 8, True), (256, 7, 16, True), (300, 19, 64, False), (1024, 25, 64, True)):
        v0, v1, gd, gm = compare(B, C, D, dev, seed=B, balanced=bal)
        good = abs(v0 - v1) <= 1e-5 * max(1, abs(v0)) and gd <= 1e-5 * max(1e-3, gm)
        ok &= good
        print(f"B={B} C={C} cân bằng={bal}: mất mát {v0:.7f} và {v1:.7f}, lệch gradient lớn nhất {gd:.2e} "
              f"(gradient lớn nhất {gm:.2e}) {'KHỚP' if good else 'LỆCH'}")
    print("thời gian một bước (giây), B=4096 C=25 D=64:", timing(4096, 25, 64, dev, steps=3 if a.device == "cpu" else 10))
    sys.exit(0 if ok else 1)
