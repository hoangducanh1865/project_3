"""Phân tích lần kết nối theo cặp máy (D3FEND D3-CAA, Connection Attempt Analysis): ngữ cảnh nhiều flow.

Một số tấn công OOD không lộ ra ở từng flow. Ví dụ backdoor, ransomware của Edge-IIoTset: máy nạn nhân lặp lại kết nối
ra máy điều khiển (SYN rồi bị RST, 2 gói), mỗi flow giống hệt một flow quét cổng hay một kết nối hỏng bình thường. Tín
hiệu nằm ở sự lặp lại: cùng nguồn, cùng đích, cùng cổng, nhiều lần thất bại trong một khoảng thời gian ngắn.

Quy tắc (tự thiết kế): kết nối TCP thất bại là flow TCP có tối đa 3 gói và có cờ RST. Đếm số kết nối thất bại theo
(nguồn, đích, cổng đích) trong cửa sổ cố định; cảnh báo khi số đếm từ ngưỡng trở lên. IP và cổng chỉ dùng để gom nhóm,
không là đặc trưng của mô hình học, và quy tắc không dùng danh mục tài sản hay máy tấn công.

Dữ liệu flow của dự án đã lấy mẫu theo tệp PCAP, nên số đếm được nhân với nghịch đảo tỉ lệ lấy mẫu (`weight`).
"""
import numpy as np
import pandas as pd

KEY = ["src_ip", "dst_ip", "dst_port"]
WINDOW_MS = 10 * 60 * 1000
THRESHOLD = 20


def failed_tcp(df):
    """Mặt nạ kết nối TCP thất bại: giao thức 6, tối đa 3 gói, có RST."""
    return ((df["protocol"] == 6) & (df["bidirectional_packets"] <= 3) & (df["bidirectional_rst_packets"] > 0)).to_numpy()


def attempt_windows(df, window_ms=WINDOW_MS, weight=None):
    """-> bảng (nguồn, đích, cổng, cửa sổ): n là số kết nối thất bại đã nhân trọng số lấy mẫu, n_raw là số flow thật có
    trong dữ liệu, label là nhãn chiếm đa số (chỉ để chấm), flows là chỉ số các flow thuộc cửa sổ."""
    m = failed_tcp(df)
    t = df.loc[m, KEY + ["bidirectional_first_seen_ms"] + (["label"] if "label" in df else [])].copy()
    t["w"] = t["bidirectional_first_seen_ms"] // window_ms
    t["wt"] = 1.0 if weight is None else np.asarray(weight)[m]
    t["i"] = np.flatnonzero(m)
    g = t.groupby(KEY + ["w"])
    out = g.agg(n=("wt", "sum"), n_raw=("wt", "size"), flows=("i", list))
    if "label" in t:
        out["label"] = g["label"].agg(lambda s: s.mode().iloc[0])
    return out.reset_index()


def flag_flows(df, threshold=THRESHOLD, window_ms=WINDOW_MS, weight=None):
    """-> mặt nạ flow thuộc một cửa sổ vượt ngưỡng (để gộp với điểm của mô hình ở mức flow)."""
    w = attempt_windows(df, window_ms, weight)
    out = np.zeros(len(df), bool)
    for idx in w.loc[w["n"] >= threshold, "flows"]:
        out[idx] = True
    return out
