"""Kernel Kaggle (2×T4): chạy một phần lưới tuần 9 (scripts/grid.py, GRID=w9). Đẩy bằng scripts/kaggle/grid/push.sh <PART>.

Kết quả: /kaggle/working/out/jobs/<mã>/result.json và job.log. Lấy về:
    kaggle kernels output hoangducanh18650/project3-w9-<part> -p <thư mục> --file-pattern '.*(log|result[.]json)$'
"""
import glob
import os
import subprocess
import time

GRID = "w9"
PART = "ds"
COMMIT = "exp/hard-benchmarks"
HOURS = 11.0          # sau mốc này không mở lần chạy mới, để kernel kết thúc trước giới hạn 12 giờ
W = "/kaggle/working"
T0 = time.time()


def sh(cmd, **kw):
    print("$", cmd, flush=True)
    return subprocess.run(cmd, shell=True, check=True, **kw)


# ds_rest: chạy tiếp phần ds còn thiếu. Kết quả cũ (kernel project3-w9-ds gắn qua kernel_sources) chép vào thư mục
# kết quả; run_queue bỏ qua lần chạy đã có result.json vì thư mục lần chạy đặt theo mã băm của dòng tham số.
if PART == "ds_rest":
    for p in glob.glob("/kaggle/input/**/out/jobs/*/result.json", recursive=True):
        d = f"{W}/out/jobs/{os.path.basename(os.path.dirname(p))}"
        os.makedirs(d, exist_ok=True)
        subprocess.run(["cp", p, d], check=True)
    print("đã có", len(glob.glob(f"{W}/out/jobs/*/result.json")), "lần chạy", flush=True)
    PART = "ds"
sh(f"git clone -q https://github.com/hoangducanh1865/project_3 {W}/project_3 && git -C {W}/project_3 checkout -q {COMMIT}")
os.chdir(f"{W}/project_3")
sh("pip install -q hydra-core")
sh("git clone -q https://github.com/jackwilkie/CLOSR third_party/CLOSR")
env = dict(os.environ, CACHE_DIR=f"{W}/cache", OUT_ROOT=f"{W}/out", CLOSR_DIR=f"{W}/project_3/third_party/CLOSR",
           GRID=GRID, PART=PART, NGPU=str(max(1, int(os.environ.get("NGPU_OVERRIDE", "0")) or
                                             len(subprocess.run("nvidia-smi -L", shell=True, capture_output=True,
                                                                text=True).stdout.strip().splitlines()))),
           DEADLINE=str(T0 + HOURS * 3600))
ds = glob.glob("/kaggle/input/**/datasense_flows.parquet", recursive=True)
edge = glob.glob("/kaggle/input/**/edge_flows.parquet", recursive=True)
if ds:
    env["DATASENSE_PARQUET"] = ds[0]
if edge:
    env["EDGE_PARQUET"] = edge[0]
os.makedirs(f"{W}/cache", exist_ok=True)
print("NGPU", env["NGPU"], "dữ liệu", ds, edge, flush=True)
# tạo cache .npz trước để các tiến trình song song không cùng ghi một tệp
sh("python -c \"from omegaconf import OmegaConf; from src.data import load_csv; import os; "
   "[load_csv(OmegaConf.load(f'conf/dataset/{d}.yaml')) for d in ['datasense', 'edge'] "
   "if os.environ.get(d.upper() + '_PARQUET')]\"", env=env)
if PART == "cross":    # bằng chứng về phân phối dữ liệu (góp ý 2), chạy nhanh trên CPU
    os.makedirs(f"{W}/out", exist_ok=True)
    for s_, t_ in (("datasense", "edge"), ("edge", "datasense")):
        subprocess.run(f"python scripts/data_shift.py --src {s_} --tgt {t_} --out {W}/out/data_shift_{s_}_{t_}.json",
                       shell=True, env=env)
sh("python scripts/grid.py > runs.txt && wc -l runs.txt", env=env)
n = int(env["NGPU"])
sh(f"python scripts/run_queue.py runs.txt {2 * n} {W}/out", env=env)   # hai lần chạy mỗi GPU
sh(f"python scripts/run_queue.py runs.txt {n} {W}/out", env=env)       # chạy lại lần lỗi (ví dụ hết bộ nhớ GPU), mỗi GPU một
ok = len(glob.glob(f"{W}/out/jobs/*/result.json"))
print(f"xong {ok} lần chạy trong {(time.time() - T0) / 3600:.1f} giờ", flush=True)
sh(f"rm -rf {W}/cache {W}/project_3")
