"""Hàm mất mát CLOSR [16] tính gọn, cho cùng giá trị và gradient với losses/closr_loss.py của mã gốc.

Mã gốc tính, cho mỗi lớp c, ma trận khoảng cách B x B rồi che bằng mặt nạ: tổng C x B x B phần tử mỗi bước, với
B = 4096 và C khoảng 25 đầu (họ + chiến thuật) là khoảng 400 triệu phần tử, mỗi phần tử qua khoảng 15 phép toán. Bước
huấn luyện vì thế bị giới hạn bởi băng thông bộ nhớ GPU (khoảng 1,7 giây trên T4).

Với lớp c, cả cặp giống (y_i = y_j = c) lẫn cặp khác (y_i = c, y_j != c) đều có y_i = c. Các hàng i khác không đóng góp
gì (khoảng cách bị thay bằng 0 hoặc bằng margin, relu(margin - margin) = 0). Chỉ cần tính n_c x B phần tử cho lớp c,
tổng mọi lớp là B x B: ít hơn C lần, cùng công thức (loss_calc của mã gốc: squared=True, alpha=0.5, eps=1e-6).
Kiểm tra trùng khớp: scripts/check_fast_loss.py.
"""
import torch
import torch.nn.functional as F


def closr_loss(x, y, margin=1.0, eps=1e-6, alpha=0.5):
    """x: B x C x D (một embedding cho mỗi đầu lớp), y: B nhãn. Trung bình mất mát của C lớp, như CLOSRLoss."""
    x = F.normalize(x, p=2, dim=-1)
    out = []
    for c in range(x.shape[1]):
        rows = torch.nonzero(y == c).squeeze(1)
        if rows.numel() == 0:            # lớp vắng mặt trong lô: mã gốc cho mất mát 0
            out.append(x.sum() * 0.0)
            continue
        e = x[:, c]
        d = (1 - e[rows] @ e.T) / 2      # n_c x B, cùng công thức (1 - cos) / 2 của mã gốc
        same = (y == c).unsqueeze(0)
        sim = d * same
        n_sim = (sim > eps).sum()
        sim_loss = (sim ** 2).sum() / (n_sim + eps)
        dis = F.relu(margin - torch.where(same, torch.full_like(d, margin), d)) ** 2
        n_dis = (dis > eps).sum()
        dis_loss = dis.sum() / (n_dis + eps)
        out.append(alpha * sim_loss + (1 - alpha) * dis_loss)
    return torch.stack(out).mean()


class FastCLOSRLoss(torch.nn.Module):
    """Thay thế losses.closr_loss.CLOSRLoss(m=margin, squared=True, n_classes=C): cùng chữ ký forward(x=, y=)."""

    def __init__(self, m=1.0, n_classes=None, **_):
        super().__init__()
        self.m, self.n_classes = m, n_classes

    def forward(self, x, y):
        return closr_loss(x, y, margin=self.m)
