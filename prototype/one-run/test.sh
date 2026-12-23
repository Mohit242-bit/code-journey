#!/bin/sh
# test.sh : runs everything and prints the score. Needs clang 14 or newer with its llvm tools, and python3.
# All working files go to a new temporary folder that is deleted at the end (KEEP=1 keeps it).
cd "$(dirname "$0")" || exit 1; w=$(mktemp -d); [ -n "$KEEP" ] && echo "working folder: $w" || trap 'rm -rf "$w"' EXIT
jobs=${JOBS:-$(( $(nproc) / 2 ))}; [ $jobs -gt 0 ] || jobs=1                                  # JOBS=2 ./test.sh when the computer is busy
echo 'int main(void){return 0;}' > "$w/first.c"; ./cj-cc -o "$w/first" "$w/first.c" || exit 1       # builds the recorder once, before the parallel part
ls tests/odd/*.c | xargs -P $(( (jobs + 1) / 2 )) -I{} tests/odd.sh {} "$w/odd" > "$w/odd.txt" &                          # one of them is slow to read, so it runs beside the others
for set in set1-first set2 set3 set4-never-seen; do
  ls tests/$set/*.c | xargs -P $jobs -I{} tests/one.sh {} "$w/$set" > "$w/$set.txt"
  echo "$set: right line $(grep -c 'RIGHT LINE' "$w/$set.txt"), on the card $(grep -c 'on the card' "$w/$set.txt"), missed $(grep -c -E 'MISSED|FAILED' "$w/$set.txt"), of $(grep -c . "$w/$set.txt")"
done
[ -n "$ALL" ] && sort "$w"/set*.txt
wait; echo "unusual programs:"; sort "$w/odd.txt" | sed 's/^/  /'
