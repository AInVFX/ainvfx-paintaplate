#!/bin/bash
# Prepare a CPU ComfyUI for the live tests, as a pod and people get it today: ComfyUI's newest release and ComfyUI-LTXVideo's
# main branch (tools/pins.sh), or COMFY_REF and LTX_REF; this pack linked in, empty placeholder model files. It prints the
# versions it took, then COMFYUI_DIR=<path> as its last line.
#   bash tools/ci_comfyui.sh [workdir]
set -euo pipefail
W=${1:-$PWD/.ci}
PACK=$(cd "$(dirname "$0")/.." && pwd)
PY=${PYTHON:-python}
# shellcheck source-path=SCRIPTDIR source=pins.sh
. "$(dirname "$0")/pins.sh"
COMFY_REF=${COMFY_REF:-$(latest_comfy)}; COMFY_REF=${COMFY_REF:-$COMFY_PIN}  # GitHub listed no release: the oldest one the pack supports
LTX_REF=${LTX_REF:-origin/HEAD}
C="$W/ComfyUI"
mkdir -p "$W"
[ -d "$C" ] || git clone -q --filter=blob:none https://github.com/Comfy-Org/ComfyUI "$C"
git -C "$C" checkout -q "$COMFY_REF"
L="$C/custom_nodes/ComfyUI-LTXVideo"
[ -d "$L" ] || git clone -q --filter=blob:none https://github.com/Lightricks/ComfyUI-LTXVideo "$L"
git -C "$L" checkout -q "$LTX_REF"
echo "ComfyUI $COMFY_REF ($(git -C "$C" rev-parse --short HEAD)), ComfyUI-LTXVideo $(git -C "$L" rev-parse --short HEAD) of $(git -C "$L" log -1 --format=%cs)" >&2
ln -sfn "$PACK" "$C/custom_nodes/ainvfx-paintaplate"
"$PY" -c "import torch" 2>/dev/null || "$PY" -m pip install -q torch torchvision torchaudio --index-url https://download.pytorch.org/whl/cpu
"$PY" -m pip install -q -r "$C/requirements.txt" -r "$L/requirements.txt" -r "$PACK/requirements.txt"
"$PY" "$PACK/tools/placeholders.py" "$C" >&2
echo "COMFYUI_DIR=$C"
