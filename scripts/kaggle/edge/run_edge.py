"""Kernel Kaggle (CPU): trích flow Edge-IIoTset từ PCAP gốc bằng NFStream (src/edge.py).
Đẩy: kaggle kernels push -p scripts/kaggle/edge. Kết quả /kaggle/working/edge/edge_flows.parquet, edge_report.json.
Kernel khác dùng kết quả này qua kernel_sources: hoangducanh18650/project3-edge-flows.
"""
import glob
import os
import subprocess

COMMIT = "exp/hard-benchmarks"
W = "/kaggle/working"


def sh(cmd):
    print("$", cmd, flush=True)
    subprocess.run(cmd, shell=True, check=True)


sh(f"git clone -q https://github.com/hoangducanh1865/project_3 {W}/project_3 && git -C {W}/project_3 checkout -q {COMMIT}")
sh("pip install -q nfstream")
root = os.path.dirname(glob.glob("/kaggle/input/**/Readme.txt", recursive=True)[0])
os.chdir(f"{W}/project_3")
sh(f"python -m src.edge --root '{root}' --out {W}/edge")
sh(f"rm -rf {W}/project_3")
