#!/usr/bin/env bash
# shellcheck disable=SC2034  # read by the scripts that source this file
# What tools/pod_setup.sh and tools/ci_comfyui.sh install, so that a pod and the live tests meet what people install today:
# ComfyUI's newest release (latest_comfy) and ComfyUI-LTXVideo's main branch. COMFY_PIN is the oldest ComfyUI release the
# pack supports, which requires-comfyui names in pyproject.toml: the scripts fall back on it when GitHub lists no release.
# Model revisions live in get_models.py.
latest_comfy() { timeout 60 git ls-remote --tags --refs --sort=-v:refname https://github.com/Comfy-Org/ComfyUI 'v*' 2>/dev/null | sed -n '1s|.*refs/tags/||p'; }
COMFY_PIN=71096d1a
COMFY_TAG=v0.45.3  # COMFY_PIN's tag: tools/pod_setup.sh clones it one commit deep
