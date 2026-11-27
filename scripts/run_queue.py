"""Chạy song song các lần chạy src.run trên một GPU lớn. Mỗi dòng của file là một bộ tham số Hydra.

Mỗi lần chạy có thư mục riêng theo mã băm của dòng, nên chạy lại file sẽ bỏ qua các lần đã có result.json.
Dùng: python scripts/run_queue.py <file> <số tiến trình> <thư mục kết quả>
Biến môi trường: NGPU (chia lần chạy cho nhiều GPU), DEADLINE (giây epoch, sau mốc này không mở lần chạy mới).
"""
import hashlib
import os
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from threading import Lock

done = 0
lock = Lock()


def run(i, line, out, total):
    global done
    job = hashlib.sha1(line.encode()).hexdigest()[:12]
    path = f"{out}/jobs/{job}"
    os.makedirs(path, exist_ok=True)
    code, t0 = 0, time.time()
    if time.time() > float(os.environ.get("DEADLINE", "inf")):   # hết giờ của phiên: không mở lần chạy mới
        code = "hết giờ"
    elif not os.path.exists(f"{path}/result.json"):
        env = dict(os.environ, OMP_NUM_THREADS="2", OPENBLAS_NUM_THREADS="2")
        if os.environ.get("NGPU"):   # chia đều các lần chạy cho nhiều GPU
            env["CUDA_VISIBLE_DEVICES"] = str(i % int(os.environ["NGPU"]))
        with open(f"{path}/job.log", "w") as log:
            code = subprocess.run(f"python -m src.run {line} hydra.run.dir={path}", shell=True, env=env,
                                  stdout=log, stderr=log).returncode
    with lock:
        done += 1
        print(f"[{done}/{total}] mã {code} {time.time() - t0:.0f}s {line}", flush=True)


def main(file, workers, out):
    lines = [s.strip() for s in open(file) if s.strip() and not s.startswith("#")]
    with ThreadPoolExecutor(int(workers)) as pool:
        list(pool.map(lambda a: run(*a, out, len(lines)), enumerate(lines)))


if __name__ == "__main__":
    main(*sys.argv[1:])
