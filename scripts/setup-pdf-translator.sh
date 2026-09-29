#!/bin/sh
set -eu

cd "$(dirname "$0")/.."

export XDG_DATA_HOME="$PWD/.local-pdf2zh/data"
export XDG_CONFIG_HOME="$PWD/.local-pdf2zh/config"
export XDG_CACHE_HOME="$PWD/.local-pdf2zh/cache"

uv venv --python 3.12 .venv-pdf2zh
uv pip install --python .venv-pdf2zh/bin/python \
  'numpy<2' 'pdf2zh==1.9.11' 'argostranslate' 'tencentcloud-sdk-python-tmt==3.0.1257'
.venv-pdf2zh/bin/python scripts/install-argos-model.py

# PDFMathTranslate/BabelDOC keeps its models, fonts and translation cache in
# this project-local runtime home (the same location used by the app).
mkdir -p "$PWD/.local-pdf2zh/runtime-home"
PAPERLY_TRANSLATION_RUNTIME_HOME="$PWD/.local-pdf2zh/runtime-home" \
  .venv-pdf2zh/bin/python scripts/pdf2zh-local.py --help >/dev/null
