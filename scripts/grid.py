"""In danh sách lần chạy, mỗi dòng một bộ tham số cho src.run.

Dùng: python scripts/grid.py [model ...] > runs.txt && python scripts/run_queue.py runs.txt 12 $OUT_ROOT
DataSense: GRID=datasense SEEDS=0,1 python scripts/grid.py > runs.txt
Tuần 9: GRID=w9 PART=ds|cross|edge python scripts/grid.py > runs.txt
Tuần 10: GRID=w10 PART=ft python scripts/grid.py > runs.txt
Tuần 11: GRID=w11 PART=ds|cross|abl|edge python scripts/grid.py > runs.txt (DATASENSE_PARQUET là bản đã sửa nhãn)
"""
import os
import sys

FAMILIES = {
    "lycos": ["slowloris", "ssh", "bot", "portscan"],
    "nf_ton": ["ddos", "dos_attack", "xss", "injection", "password", "scanning", "backdoor", "mitm", "ransomware"],
    "nf_cic": ["bot", "hoic", "loic-http", "goldeneye", "hulk", "slowhttptest", "dos_attacks-slowloris", "ftp",
               "infilteration", "ssh"],
}
# DataSense (CIC IIoT 2025): 19 họ tự gom ở src/datasense.py; họ nào không có trong dữ liệu đã trích thì bỏ qua.
DATASENSE = ["host_discovery", "port_scan", "os_scan", "vuln_scan", "ssh_bruteforce", "telnet_bruteforce", "web_attack",
             "arp_spoofing", "impersonation", "ip_spoofing", "mirai", "syn_flood", "land_flood", "tcp_flood",
             "udp_flood", "icmp_flood", "http_flood", "mqtt_flood", "slowloris"]
CROSS = [("lycos", "lycos18"), ("lycos18", "lycos"), ("nf_ton", "nf_cic"), ("nf_cic", "nf_ton")]
MODELS = ["xgboost", "iforest", "raw_knn", "closr", "closr_knn", "hc_closr"]
if os.environ.get("GRID") == "datasense":
    MODELS = ["xgboost", "iforest", "raw_knn", "closr", "hc_closr"]
# Tuần 9: ablation và kiểm tra chéo (GRID=w9 PART=ds|cross|edge).
W9_MODELS = ["xgboost", "iforest", "raw_knn", "closr", "closr_knn", "hc_closr", "hc_closr_log"]
OLD5 = ["xgboost", "iforest", "raw_knn", "closr", "hc_closr"]     # đã có seed 0, 1 từ tuần 8 (res3)
EDGE = ["http_flood", "icmp_flood", "syn_flood", "udp_flood", "port_scan", "os_scan", "vuln_scan", "web_attack",
        "password", "mitm", "backdoor", "ransomware"]
PAIRS = [("datasense", "edge"), ("edge", "datasense")]
EXTRA = {"tabpfn": " eval_cap=5000"}    # TabPFN suy luận chậm nên đo trên ít mẫu hơn


def seeds(dataset, family=None):
    return (3, 4, 5) if dataset == "nf_cic" or family in ("mitm", "ransomware") else (2, 3, 4)


def w9(part, seeds=(0, 1, 2)):
    fams = os.environ.get("FAMS")
    for s in seeds:
        if part == "ds":
            for m in W9_MODELS:
                if m in OLD5 and s < 2:
                    continue
                for f in (fams.split(",") if fams else DATASENSE):
                    yield f"dataset=datasense protocol.heldout={f} model={m} seed={s}"
        if part == "cross":
            for src, tgt in PAIRS:
                base = f"dataset={src} protocol=cross protocol.target={tgt} protocol.calib=0.1"
                for m in W9_MODELS:
                    yield f"{base} model={m} seed={s}"
                for m in ("xgboost", "hc_closr"):
                    yield f"{base} protocol.calib_train=true model={m} seed={s}"
        if part == "edge":
            for m in W9_MODELS:
                for f in (fams.split(",") if fams else EDGE):
                    yield f"dataset=edge protocol.heldout={f} model={m} seed={s}"


def w10(part, seeds=(0, 1, 2)):
    """Tuần 10: tinh chỉnh encoder khi vào mạng mới; mỗi lần chạy thử nhiều mức trên cùng mô hình gốc."""
    if part == "ft":
        for s in seeds:
            for src, tgt in PAIRS:
                for m in ("hc_closr", "closr_knn"):
                    yield (f"dataset={src} protocol=cross protocol.target={tgt} protocol.calib=0.1 "
                           f"'protocol.calib_ft=[50,200,500]' model={m} seed={s}")


def w11(part, seeds=(0, 1, 2)):
    """Tuần 11: chạy lại mọi thứ trên DataSense đã sửa nhãn Mirai (DATASENSE_PARQUET trỏ tới bản v2) với hàm mất mát
    tính gọn. ds: giấu từng họ; cross: chéo mạng kèm tinh chỉnh encoder; abl: ablation của bước thích nghi; edge: Edge-IIoTset
    giấu từng họ."""
    ft = "'protocol.calib_ft=[50,200,500]'"
    fams = os.environ.get("FAMS")
    for s in seeds:
        if part == "ds":
            for m in W9_MODELS:
                for f in (fams.split(",") if fams else DATASENSE):
                    yield f"dataset=datasense protocol.heldout={f} model={m} seed={s}"
        if part == "cross":
            for src, tgt in PAIRS:
                base = f"dataset={src} protocol=cross protocol.target={tgt} protocol.calib=0.1"
                for m in W9_MODELS:
                    yield f"{base} model={m} seed={s}" + (f" {ft}" if m in ("hc_closr", "closr_knn") else "")
                for m in ("xgboost", "hc_closr"):
                    yield f"{base} protocol.calib_train=true model={m} seed={s}"
        if part == "abl":     # thích nghi: không phát lại dữ liệu nguồn (ft_share=1); ít dữ liệu khởi động (1%, 5%)
            for src, tgt in PAIRS:
                base = f"dataset={src} protocol=cross protocol.target={tgt} model=hc_closr seed={s} 'protocol.calib_ft=[50,200]'"
                yield f"{base} protocol.calib=0.1 model.ft_share=1.0"
                for c in (0.01, 0.05):
                    yield f"{base} protocol.calib={c}"
        if part == "edge":
            for m in W9_MODELS:
                for f in (fams.split(",") if fams else EDGE):
                    if f in ("mitm", "udp_flood"):     # không còn flow sau khi gán nhãn lại (tuần 9)
                        continue
                    yield f"dataset=edge protocol.heldout={f} model={m} seed={s}"


def lines(models):
    if os.environ.get("GRID") == "w11":
        yield from w11(os.environ.get("PART", "ds"))
        return
    if os.environ.get("GRID") == "w10":
        yield from w10(os.environ.get("PART", "ft"))
        return
    if os.environ.get("GRID") == "w9":
        yield from w9(os.environ.get("PART", "ds"))
        return
    if os.environ.get("GRID") == "datasense":
        fams = os.environ.get("FAMS", ",".join(DATASENSE)).split(",")
        for s in map(int, os.environ.get("SEEDS", "0,1").split(",")):
            for m in models:
                for f in fams:
                    yield f"dataset=datasense protocol.heldout={f} model={m} seed={s}{EXTRA.get(m, '')}"
        return
    for m in models:
        for d, fams in FAMILIES.items():
            for f in fams:
                for s in seeds(d, f):
                    yield f"dataset={d} protocol.heldout={f} model={m} seed={s}{EXTRA.get(m, '')}"
        for d, t in CROSS:
            for s in seeds(d):
                yield f"dataset={d} protocol=cross protocol.target={t} model={m} seed={s}{EXTRA.get(m, '')}"


if __name__ == "__main__":
    print("\n".join(lines(sys.argv[1:] or MODELS)))
