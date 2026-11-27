"""Edge-IIoTset (Ferrag 2022): trích flow từ PCAP gốc bằng NFStream, cùng tham số với DataSense, rồi gán nhãn lại.

Mỗi PCAP tấn công của Edge-IIoTset còn chứa lưu lượng nền của các cảm biến. Nhãn theo cả tệp sẽ gán nhầm lưu lượng nền
thành tấn công (cùng vấn đề đã sửa ở DataSense). Quy tắc ở đây:
- Thiết bị của mạng: mọi IP xuất hiện trong các PCAP lưu lượng bình thường (Normal traffic).
- Máy tấn công của một tệp: IP có mặt trong các gói Attack_label = 1 của CSV gói tin chính thức đi kèm, nhưng không
  thuộc thiết bị của mạng. Flow chạm máy tấn công là tấn công.
- Tệp có IP nguồn giả ngẫu nhiên (rất nhiều IP lạ trong gói tấn công): flow từ IP lạ tới mục tiêu là tấn công.
- Còn lại là lưu lượng nền, nhãn benign.

Chạy trên Kaggle (gắn dataset mohamedamineferrag/edgeiiotset-cyber-security-dataset-of-iot-iiot):
    python -m src.edge --root /kaggle/input/<thư mục> --out /kaggle/working/edge
"""
import argparse
import glob
import ipaddress
import json
import os
from collections import Counter

import numpy as np
import pandas as pd

# Tên tệp PCAP tấn công sang họ. Họ trùng cơ chế với DataSense dùng cùng tên; họ DataSense không có thì đặt tên mới.
FAMILIES = [
    ("http flood", "http_flood"), ("icmp flood", "icmp_flood"), ("syn flood", "syn_flood"), ("udp flood", "udp_flood"),
    ("port scanning", "port_scan"), ("fingerprinting", "os_scan"), ("vulnerability scanner", "vuln_scan"),
    ("sql injection", "web_attack"), ("xss", "web_attack"), ("uploading", "web_attack"),
    ("password", "password"), ("mitm", "mitm"), ("backdoor", "backdoor"), ("ransomware", "ransomware"),
]
CAP_ATTACK, CAP_BACKGROUND, CAP_NORMAL = 30000, 5000, 30000
SPOOF_MIN_IPS = 50        # từ chừng này IP lạ trở lên trong gói tấn công: coi là giả IP nguồn
ID_COLS = ["src_ip", "dst_ip", "src_mac", "dst_mac", "src_port", "dst_port", "protocol",
           "bidirectional_first_seen_ms", "bidirectional_last_seen_ms"]


def family_of(name):
    n = name.lower().replace("_", " ")
    for key, fam in FAMILIES:
        if key in n:
            return fam
    raise ValueError(f"chưa xếp họ cho {name}")


def extract(pcap):
    from nfstream import NFStreamer
    return NFStreamer(source=pcap, statistical_analysis=True, splt_analysis=0, n_dissections=0,
                      idle_timeout=120, active_timeout=1800, accounting_mode=1, n_meters=1).to_pandas()


def attack_profile(csv):
    """IP trong các gói tấn công theo CSV chính thức: {ip: số gói} ở phía nguồn và phía đích."""
    cols = pd.read_csv(csv, nrows=0).columns
    need = [c for c in ("ip.src_host", "ip.dst_host", "Attack_label", "Attack_type") if c in cols]
    df = pd.read_csv(csv, usecols=need, dtype=str, low_memory=False)
    lab = pd.to_numeric(df.get("Attack_label", pd.Series(["1"] * len(df))), errors="coerce").fillna(0) > 0
    a = df[lab]
    return {"n_rows": len(df), "n_attack": int(lab.sum()),
            "types": a["Attack_type"].value_counts().head(3).to_dict() if "Attack_type" in a else {},
            "src": Counter(a["ip.src_host"].dropna()), "dst": Counter(a["ip.dst_host"].dropna())}


def _ip(s):
    """IPv4 hợp lệ, không phải địa chỉ rỗng hay broadcast; CSV gốc có giá trị rác như "0", "0.0"."""
    try:
        a = ipaddress.ip_address(str(s))
    except ValueError:
        return None
    return a if a.version == 4 and not a.is_unspecified and str(a) != "255.255.255.255" else None


def label_attack_file(df, prof, devices, fam):
    """-> (nhãn, quy tắc, thông tin máy tấn công).

    CSV gốc gán Attack_label = 1 cho gần như cả tệp, nên IP Internet của lưu lượng nền (ví dụ máy chủ Google) cũng có
    trong gói "tấn công". Máy tấn công vì vậy phải là IP nội bộ, không thuộc thiết bị của mạng. Nhiều IP lạ (mọi dải)
    là dấu hiệu giả IP nguồn ngẫu nhiên.
    """
    ips = Counter({k: v for k, v in (prof["src"] + prof["dst"]).items() if _ip(k)})
    strange = {ip for ip in ips if ip not in devices}
    spoof = len(strange) >= SPOOF_MIN_IPS
    attackers = {ip for ip in strange if _ip(ip).is_private}
    target = {ip for ip, _ in Counter({k: v for k, v in prof["dst"].items() if _ip(k)}).most_common(1)}
    if spoof:     # nguồn ngẫu nhiên: giữ máy tấn công là IP lạ nhiều gói nhất để ghi lại, nhãn theo IP lạ tới mục tiêu
        hit = (~df.src_ip.isin(devices) & df.dst_ip.isin(target)).to_numpy()
        rule = "spoofed_source_to_target"
    else:
        hit = (df.src_ip.isin(attackers) | df.dst_ip.isin(attackers)).to_numpy()
        rule = "attacker_ip"
    if fam == "mitm" and attackers:    # ARP giả mạo: lưu lượng bị chuyển tiếp mang MAC của máy tấn công
        macs = set(df.loc[df.src_ip.isin(attackers), "src_mac"].str.lower())
        hit |= (df.src_mac.str.lower().isin(macs) | df.dst_mac.str.lower().isin(macs)).to_numpy()
    label = np.where(hit, fam, "benign").astype(object)
    rules = np.where(hit, rule, "background").astype(object)
    top = sorted(attackers, key=lambda ip: -ips[ip])[:5]
    return label, rules, {"attackers": top, "n_strange": len(strange), "spoofed": spoof, "target": sorted(target)}


def sample(df, label, cap_by_label, seed):
    rng = np.random.default_rng(seed)
    parts = []
    for lab, g in df.groupby(label, dropna=False):
        parts.append(g.iloc[rng.permutation(len(g))[:cap_by_label(lab)]])
    return pd.concat(parts)


def run(root, out):
    os.makedirs(out, exist_ok=True)
    normal = sorted(glob.glob(f"{root}/**/Normal traffic/**/*.pcap", recursive=True))
    attack = sorted(glob.glob(f"{root}/**/Attack traffic/*.pcap", recursive=True))
    print(len(normal), "PCAP bình thường,", len(attack), "PCAP tấn công", flush=True)
    flows, report, devices = [], [], set()
    for i, p in enumerate(normal):
        df = extract(p)
        devices |= set(df.src_ip) | set(df.dst_ip)
        name = os.path.splitext(os.path.basename(p))[0]
        df["label"], df["rule"], df["file"], df["category"] = "benign", "normal_file", f"normal_{name}", "benign"
        flows.append(sample(df, "label", lambda _: CAP_NORMAL, i))
        report.append({"file": name, "flows": len(df), "kept": len(flows[-1])})
        print(report[-1], flush=True)
    for j, p in enumerate(attack):
        name = os.path.splitext(os.path.basename(p))[0]
        fam = family_of(name)
        csvs = [c for c in glob.glob(os.path.join(os.path.dirname(p), "*.csv")) if family_of(os.path.basename(c)) == fam]
        if len(csvs) > 1:     # web_attack có ba tệp: ghép theo tên
            csvs = [c for c in csvs if _same(name, os.path.basename(c))]
        prof = attack_profile(csvs[0])
        df = extract(p)
        label, rule, info = label_attack_file(df, prof, devices, fam)
        df["label"], df["rule"], df["file"], df["category"] = label, rule, f"attack_{name}", "attack"
        kept = sample(df, "label", lambda lab: CAP_BACKGROUND if lab == "benign" else CAP_ATTACK, 100 + j)
        flows.append(kept)
        report.append({"file": name, "family": fam, "csv": os.path.basename(csvs[0]), "flows": len(df),
                       "attack_flows": int((label != "benign").sum()), "kept": len(kept),
                       "csv_attack_packets": prof["n_attack"], "csv_types": prof["types"], **info})
        print(report[-1], flush=True)
    df = pd.concat(flows, ignore_index=True)
    df.to_parquet(f"{out}/edge_flows.parquet", index=False)
    json.dump({"devices": sorted(devices), "files": report}, open(f"{out}/edge_report.json", "w"), indent=1, default=str)
    print(df.label.value_counts().to_string())


def _same(pcap_name, csv_name):
    """Ghép PCAP với CSV cùng tấn công: tên hai tệp khác nhau một chút (DDoS HTTP Flood Attacks và DDoS_HTTP_Flood_attack)."""
    norm = lambda s: "".join(c for c in s.lower().replace("attacks", "attack") if c.isalpha())
    a, b = norm(pcap_name), norm(os.path.splitext(csv_name)[0])
    return a == b or a in b or b in a or a.replace("ddos", "") == b.replace("ddos", "")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    run(a.root, a.out)
