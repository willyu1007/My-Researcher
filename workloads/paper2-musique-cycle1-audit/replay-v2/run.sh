#!/bin/sh
set -eu
exec "$EXPERIMENT_FOUNDATION_PYTHON" -I -B -S "$EXPERIMENT_FOUNDATION_CODE_DIR/entrypoint.py" "$@"
