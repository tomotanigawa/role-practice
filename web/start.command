#!/bin/bash
# ダブルクリックで起動(Mac)。ブラウザで http://localhost:8799 が開きます
cd "$(dirname "$0")"
(sleep 1 && open http://localhost:8799) &
python3 -m http.server 8799
