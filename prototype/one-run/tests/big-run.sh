#!/bin/sh
# run.sh : makes a C project with more than 200,000 lines, builds it the normal way and with the recorder, and looks for one planted bug.
top=$(cd "$(dirname "$0")/../.." && pwd); w=$(mktemp -d); trap 'rm -rf "$w"' EXIT; cd "$w" || exit 1; j=$(( $(nproc) / 2 ))
ms() { echo $(( ($(date +%s%N) - $1) / 1000000 )); }
python3 "$top/tests/big/gen.py"; cat src/*.c | wc -l | sed 's/$/ lines of C/'
t=$(date +%s%N); make -s -j$j CC="clang -w -g" O=plain app; echo "normal build $(ms $t) ms"
t=$(date +%s%N); make -s -j$j CC="$top/cj-cc" O=rec app; echo "build with the recorder $(ms $t) ms"
touch src/finish.c; t=$(date +%s%N); make -s -j$j CC="$top/cj-cc" O=rec app; echo "again after changing one file $(ms $t) ms"
export DEBUGINFOD_URLS= ASAN_OPTIONS=detect_leaks=0; echo "size of the program: normal $(du -m plain/app | cut -f1) MB, with recorder $(du -m rec/app | cut -f1) MB"
CJ_FILE=$w/good.rec timeout 20 rec/app pune 1; t=$(date +%s%N); CJ_FILE=$w/bad.rec timeout 20 rec/app maharashtra99 1 >out.txt 2>err.txt; code=$?; echo "the failing run took $(ms $t) ms"
grep -m1 -o 'finish.c.*' err.txt; python3 "$top/tests/big/compare.py" rec/app good.rec bad.rec
t=$(date +%s%N); timeout 60 python3 "$top/read.py" rec/app bad.rec --err err.txt --code $code | cut -c1-420; echo "reading took $(ms $t) ms"
