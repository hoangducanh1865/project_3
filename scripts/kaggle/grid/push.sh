#!/bin/bash
# Đẩy một phần lưới tuần 9 lên Kaggle: scripts/kaggle/grid/push.sh ds|cross|edge
# Cần KAGGLE_API_TOKEN. Phần cross và edge cần kernel project3-edge-flows đã chạy xong.
set -e
PART=$1
D=$(mktemp -d)
sed "s/^PART = \"ds\"/PART = \"$PART\"/" "$(dirname "$0")/run_grid.py" > "$D/run_grid.py"
SRC='"hoangducanh18650/project3-datasense-flows"'
KS='[]'
[ "$PART" != "ds" ] && KS='["hoangducanh18650/project3-edge-flows"]'
cat > "$D/kernel-metadata.json" <<META
{"id": "hoangducanh18650/project3-w9-$PART", "title": "project3-w9-$PART", "code_file": "run_grid.py",
 "language": "python", "kernel_type": "script", "is_private": true, "enable_gpu": true, "enable_internet": true,
 "machine_shape": "NvidiaTeslaT4", "dataset_sources": [$SRC], "competition_sources": [], "kernel_sources": $KS,
 "model_sources": []}
META
kaggle kernels push -p "$D"
rm -rf "$D"
