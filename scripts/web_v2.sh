#!/bin/bash
# Dựng lại dữ liệu web trên DataSense đã sửa nhãn (tuần 11). Chạy trên máy có GPU, trong thư mục repo:
#   V2=/content/v2 ART=/content/art_v2 OUT=/content/live_v2 bash scripts/web_v2.sh
# V2 chứa datasense_flows.parquet (bản sửa nhãn), attacks.csv, devices.csv, relabel_all.csv.
set -e
export DATASENSE_PARQUET=$V2/datasense_flows.parquet CACHE_DIR=${CACHE_DIR:-/content/cache_web} TORCH_FORCE_NO_WEIGHTS_ONLY_LOAD=1
mkdir -p $CACHE_DIR $OUT
HELD=impersonation
python -m src.run dataset=datasense protocol.heldout=$HELD model=hc_closr seed=0 clean=false artifact_dir=$ART/hc_closr hydra.run.dir=$ART/run
python scripts/build_stream.py --data $V2 --model $ART/hc_closr --heldout $HELD --out $ART/stream
python scripts/eval_grouping.py --art $ART --out $OUT/grouping.json
python scripts/precompute_live.py --art $ART --out $OUT --grouping $OUT/grouping.json
python scripts/build_sources.py --data $V2 --out $OUT/sources.json
python scripts/build_attacks.py --art $ART --out $OUT/attacks.json --compare
python scripts/eval_priority.py --live $OUT --out $OUT/priority.json
echo "XONG web_v2"
