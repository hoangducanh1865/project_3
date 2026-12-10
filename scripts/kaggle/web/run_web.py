"""Kernel Kaggle (T4): dựng lại dữ liệu web trên DataSense đã sửa nhãn (scripts/web_v2.sh). Đẩy: kaggle kernels push -p
scripts/kaggle/web. Kết quả /kaggle/working/live_v2 (timeline, attacks, priority, grouping, sources) và art_v2 (mô hình, kho flow).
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
v2 = os.path.dirname(glob.glob("/kaggle/input/**/datasense_flows.parquet", recursive=True)[0])
env = dict(os.environ, V2=v2, ART=f"{W}/art_v2", OUT=f"{W}/live_v2", CACHE_DIR=f"{W}/cache",
           CLOSR_DIR=f"{W}/project_3/third_party/CLOSR")
sh("bash scripts/web_v2.sh 2>&1 | tee /kaggle/working/web_v2.log", env=env)
sh(f"rm -rf {W}/cache {W}/project_3")
