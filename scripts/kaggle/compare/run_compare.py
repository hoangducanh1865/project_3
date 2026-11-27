"""Kernel Kaggle (T4): dựng lại attacks.json cho trang Diễn tập, kèm kết luận của XGBoost và CLOSR [16] trên cùng flow.
Đẩy: kaggle kernels push -p scripts/kaggle/compare. Kết quả /kaggle/working/attacks.json.
"""
import glob
import os
import subprocess

COMMIT = "exp/hard-benchmarks"
W = "/kaggle/working"


def sh(cmd, **kw):
    print("$", cmd, flush=True)
    subprocess.run(cmd, shell=True, check=True, **kw)


sh(f"git clone -q https://github.com/hoangducanh1865/project_3 {W}/project_3 && git -C {W}/project_3 checkout -q {COMMIT}")
os.chdir(f"{W}/project_3")
sh("pip install -q hydra-core")
sh("git clone -q https://github.com/jackwilkie/CLOSR third_party/CLOSR")
find = lambda name: glob.glob(f"/kaggle/input/**/{name}", recursive=True)[0]
for sub, name in (("hc_closr", "model.pt"), ("stream", "pool.npz"), ("stream", "card.json")):
    os.makedirs(f"{W}/art/{sub}", exist_ok=True)
    os.symlink(find(name), f"{W}/art/{sub}/{name}")
env = dict(os.environ, DATASENSE_PARQUET=find("datasense_flows.parquet"), CACHE_DIR=W, TORCH_FORCE_NO_WEIGHTS_ONLY_LOAD="1",
           CLOSR_DIR=f"{W}/project_3/third_party/CLOSR")
sh(f"python scripts/build_attacks.py --art {W}/art --out {W}/attacks.json --compare 2>&1 | tee {W}/compare.log", env=env)
sh(f"rm -rf {W}/project_3 {W}/art {W}/*.npz")
