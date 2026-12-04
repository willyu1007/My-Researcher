#!/bin/sh
set -eu
exec "$EXPERIMENT_FOUNDATION_PYTHON" "$EXPERIMENT_FOUNDATION_CODE_DIR/entrypoint.py" "$@"
