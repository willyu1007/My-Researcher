#!/bin/sh
set -eu
cd "$(dirname "$0")"
# torch comes from the digest-pinned PyTorch image; everything else installs from the hashed lock.
# The venv keeps the model stack apart from EF's pinned hub CLI that uploads result.json.
WORKLOAD_VENV="${EXPERIMENT_FOUNDATION_OUTPUT_DIR:?}/workload-venv"
python3 -m venv --system-site-packages "$WORKLOAD_VENV"
"$WORKLOAD_VENV/bin/python" -m pip install --disable-pip-version-check --no-deps --require-hashes -r requirements.lock
exec "$WORKLOAD_VENV/bin/python" entrypoint.py "$@"
