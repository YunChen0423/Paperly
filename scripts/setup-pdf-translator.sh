#!/bin/sh
set -eu

cd "$(dirname "$0")/.."

export XDG_DATA_HOME="$PWD/.local-pdf2zh/data"
export XDG_CONFIG_HOME="$PWD/.local-pdf2zh/config"
export XDG_CACHE_HOME="$PWD/.local-pdf2zh/cache"

uv venv --python 3.12 .venv-pdf2zh
uv pip install --python .venv-pdf2zh/bin/python \
  'pdf2zh==1.9.11' 'argostranslate' 'tencentcloud-sdk-python-tmt==3.0.1257'
.venv-pdf2zh/bin/python scripts/install-argos-model.py
