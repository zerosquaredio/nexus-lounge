#!/usr/bin/env bash
# Builds Basis Universal's transcoder for the browser without string
# evaluation (Emscripten's DYNAMIC_EXECUTION=0), so the 3D pages' policy
# needs 'wasm-unsafe-eval' but never 'unsafe-eval'. The same flags as the
# repository's webgl/transcoder/CMakeLists.txt at the tag, besides that one,
# Zstandard left out (the hub's copies are BasisLZ only) and the module
# made for the web and workers alone. The wrappers use std::mutex, which
# only the encoder's headers bring in, so <mutex> is included for them.
# Of the options a page may hand the module, it reads the two three.js's
# KTX2 loader gives (the WebAssembly's bytes, and what to call once ready).
#
#   EMSDK=/c/dev/emsdk ./build_transcoder.sh <basis_universal source dir> <out dir>
set -euo pipefail
SRC=$1
OUT=$2
. "${EMSDK:?set EMSDK to the Emscripten SDK}/emsdk_env.sh" >/dev/null 2>&1
DEFS="-DNDEBUG -DBASISD_SUPPORT_UASTC_HDR=1 -DBASISD_SUPPORT_UASTC=1 -DBASISD_SUPPORT_BC7=1 \
 -DBASISD_SUPPORT_ATC=0 -DBASISD_SUPPORT_ASTC_HIGHER_OPAQUE_QUALITY=0 -DBASISD_SUPPORT_PVRTC2=0 \
 -DBASISD_SUPPORT_FXT1=0 -DBASISD_SUPPORT_ETC2_EAC_RG11=0 -DBASISU_SUPPORT_ENCODING=0 \
 -DBASISD_ENABLE_DEBUG_FLAGS=1 -DBASISD_SUPPORT_KTX2=1 -DBASISD_SUPPORT_KTX2_ZSTD=0"
TMP=$(mktemp -d)
em++ -std=c++17 -O3 -fno-strict-aliasing $DEFS -I"$SRC/transcoder" -c "$SRC/transcoder/basisu_transcoder.cpp" -o "$TMP/t.o"
em++ -std=c++17 -O3 -fno-strict-aliasing $DEFS -I"$SRC/transcoder" -include mutex -c "$SRC/webgl/transcoder/basis_wrappers.cpp" -o "$TMP/w.o"
mkdir -p "$OUT"
em++ -O3 "$TMP/t.o" "$TMP/w.o" -o "$OUT/basis_transcoder.js" --bind \
  -sALLOW_MEMORY_GROWTH=1 -sMALLOC=emmalloc -sMODULARIZE=1 -sEXPORT_NAME=BASIS -sASSERTIONS=0 \
  "-sEXPORTED_RUNTIME_METHODS=['HEAP8']" -sDYNAMIC_EXECUTION=0 -sENVIRONMENT=web,worker \
  "-sINCOMING_MODULE_JS_API=['wasmBinary','onRuntimeInitialized']"
rm -rf "$TMP"
emcc --version | head -1
