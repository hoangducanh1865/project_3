#!/bin/bash
# Đẩy một phần lưới tuần 9 lên Kaggle: scripts/kaggle/grid/push.sh ds|cross|edge|ds_rest
# Cần KAGGLE_API_TOKEN. Phần cross và edge cần kernel project3-edge-flows đã chạy xong.
# ds_rest (tuần 10): kernel project3-w10-ds-rest chạy tiếp phần ds còn thiếu, đọc kết quả cũ của project3-w9-ds.
# Tuần 11: GRID=w11 scripts/kaggle/grid/push.sh ds  (dữ liệu đã sửa nhãn Mirai, dataset project3-datasense-v2 có cả Edge)
set -e
PART=$1
GRID=${GRID:-w9}
D=$(mktemp -d)
sed -e "s/^PART = \"ds\"/PART = \"$PART\"/" -e "s/^GRID = \"w9\"/GRID = \"$GRID\"/" "$(dirname "$0")/run_grid.py" > "$D/run_grid.py"
SRC='"hoangducanh18650/project3-datasense-flows"'
KS='[]'
ID="w9-$PART"
[ "$PART" != "ds" ] && KS='["hoangducanh18650/project3-edge-flows"]'
[ "$PART" = "ds_rest" ] && KS='["hoangducanh18650/project3-w9-ds"]' && ID="w10-ds-rest"
[ "$GRID" = "w11" ] && SRC='"hoangducanh18650/project3-datasense-v2"' && KS='[]' && ID="w11-$PART"
cat > "$D/kernel-metadata.json" <<META
{"id": "hoangducanh18650/project3-$ID", "title": "project3-$ID", "code_file": "run_grid.py",
 "language": "python", "kernel_type": "script", "is_private": true, "enable_gpu": true, "enable_internet": true,
 "machine_shape": "NvidiaTeslaT4", "dataset_sources": [$SRC], "competition_sources": [], "kernel_sources": $KS,
 "model_sources": []}
META
kaggle kernels push -p "$D"
rm -rf "$D"
