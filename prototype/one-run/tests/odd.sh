#!/bin/sh
# odd.sh FILE.c WORKDIR : an unusual program (threads, fork, signals, longjmp ...). Does it still behave the same when we record it?
here=$(cd "$(dirname "$0")/.." && pwd); c=$(readlink -f "$1"); input=$(dirname "$c")/in.txt; n=$(basename "$c" .c); w=$2/$n; mkdir -p "$w"; cd "$w" || exit 1
CJ_MODE=watch "$here/cj-cc" -o p "$c" 2>build.txt || { echo "$n BUILD FAILED $(head -1 build.txt)"; exit; }
clang -w -g -O0 "$c" -lm -lpthread -o plain; timeout 3 ./plain "$input" >want.txt 2>/dev/null; code0=$?
export DEBUGINFOD_URLS= ASAN_OPTIONS=detect_leaks=0 CJ_FILE="$w/r.rec" CJ_EVENTS=262144
timeout 4 ./p "$input" >got.txt 2>err.txt; code=$?
same="output different"; cmp -s want.txt got.txt && same="output the same"; [ $code0 = $code ] || same="$same, exit code $code0 -> $code"
timeout ${READ_LIMIT:-25} python3 "$here/read.py" ./p r.rec --err err.txt --code $code >card.txt 2>trace.txt || { echo "$n: $same, READER STOPPED (longer than ${READ_LIMIT:-25} s, or an error)"; exit; }
python3 -c "import json; c=json.load(open('card.txt')); print('$n: $same, card says', c['status'], c.get('why','')[:70])"
