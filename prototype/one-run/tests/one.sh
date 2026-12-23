#!/bin/sh
# one.sh FILE.c WORKDIR : builds one small program with a planted bug, runs it ONCE, reads the recording, prints one line.
# The first line of the .c file can hold the input and the right result:   // IN 10,20 OUT 30
# The right answer is the line with the mark CAUSE. The reader never uses this mark.
here=$(cd "$(dirname "$0")/.." && pwd); c=$(readlink -f "$1"); n=$(basename "$c" .c); w=$2/$n; mkdir -p "$w"; cd "$w" || exit 1
in=$(sed -n '1s/.*IN \([^ ]*\).*/\1/p' "$c"); want=$(sed -n '1s/.*OUT \([^ ]*\).*/\1/p' "$c")
"$here/cj-cc" -o p "$c" 2>build.txt || { echo "$n BUILD FAILED"; head -3 build.txt; exit; }
export DEBUGINFOD_URLS= ASAN_OPTIONS=detect_leaks=0:abort_on_error=0 UBSAN_OPTIONS=print_stacktrace=0 CJ_FILE="$w/r.rec" CJ_EVENTS=262144
echo "$in" | timeout 2 ./p >out.txt 2>err.txt; code=$?
set -- ./p r.rec --err err.txt --out out.txt --code $code; [ -n "$want" ] && set -- "$@" --expect "$want"
timeout 40 python3 "$here/read.py" "$@" >card.txt 2>trace.txt
python3 - "$n" "$c" <<'P'
import json, sys
name, source = sys.argv[1:3]; right = next(i for i, l in enumerate(open(source), 1) if '/*CAUSE*/' in l)
try: card = json.load(open('card.txt'))
except Exception: print(f'{name:16} READER FAILED', open('trace.txt').read().strip().split('\n')[-1][:120]); sys.exit()
born = card['born'][1] if card.get('born') else None; lines = [x[0][1] for x in card['chain']] + ([card['stopped'][1]] if card.get('stopped') else [])
result = 'RIGHT LINE' if born == right else 'on the card' if right in lines else 'MISSED'
print(f"{name:16} {result:11}  right line {right:3}, tool says {born}   {card['status']}: {card.get('why', '')[:60]}")
P
