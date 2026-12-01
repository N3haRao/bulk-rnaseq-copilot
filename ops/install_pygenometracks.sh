#!/usr/bin/env bash
# =============================================================================
# ops/install_pygenometracks.sh  --  pyGenomeTracks for the sashimi plots (once per server)
# =============================================================================
# Makes a conda environment with pyGenomeTracks at $COPILOT_HOME/envs/pygenometracks (or the folder given as $1).
# The site finds it there by itself and draws its sashimi plots with it; elsewhere set PYGENOMETRACKS_PYTHON to
# <env>/bin/python. Without it the site draws them itself. No restart needed.
#
# pyGenomeTracks is GPL-3.0; the site runs it as a separate program (backend/app/sashimi_pgt.py).
#
# Uses micromamba: the one inside the site image (rnaseq-copilot.sif) if there is one, else micromamba / mamba /
# conda on the PATH.
#
#   ops/install_pygenometracks.sh                  # -> $COPILOT_HOME/envs/pygenometracks
#   ops/install_pygenometracks.sh /path/to/env
# =============================================================================
set -euo pipefail
COPILOT_HOME=${COPILOT_HOME:-$HOME/rnaseq-copilot}
ENV=${1:-$COPILOT_HOME/envs/pygenometracks}
SPECS=(python=3.12 "pygenometracks=3.9")

if [ -x "$ENV/bin/python" ] && "$ENV/bin/python" -c "import pygenometracks" 2>/dev/null; then
  echo "pyGenomeTracks is already installed in $ENV"; exit 0
fi
mkdir -p "$(dirname "$ENV")"
if [ -f "$COPILOT_HOME/rnaseq-copilot.sif" ] && { command -v apptainer >/dev/null || command -v singularity >/dev/null; }; then
  A=$(command -v apptainer || command -v singularity)
  echo "Installing pyGenomeTracks into $ENV with the site image's micromamba ..."
  "$A" exec --bind "$(dirname "$ENV")" "$COPILOT_HOME/rnaseq-copilot.sif" micromamba create -y \
    -r "$(dirname "$ENV")/.mamba" -p "$ENV" -c conda-forge -c bioconda "${SPECS[@]}"
elif command -v micromamba >/dev/null; then
  micromamba create -y -p "$ENV" -c conda-forge -c bioconda "${SPECS[@]}"
elif command -v mamba >/dev/null; then
  mamba create -y -p "$ENV" -c conda-forge -c bioconda "${SPECS[@]}"
elif command -v conda >/dev/null; then
  conda create -y -p "$ENV" -c conda-forge -c bioconda "${SPECS[@]}"
else
  echo "No micromamba, mamba or conda found (and no site image)." >&2; exit 1
fi
rm -rf "$(dirname "$ENV")/.mamba/pkgs"
"$ENV/bin/pyGenomeTracks" --version
echo "pyGenomeTracks installed: $ENV"
echo "Test it with the site's tests:  PYGENOMETRACKS_PYTHON=$ENV/bin/python pytest backend/tests/test_igv.py -k sashimi"
