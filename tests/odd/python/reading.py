import sys

n = int(input("How many? "))
rows = []
for _ in range(n):
    a, b = map(int, input().split())
    rows.append((a, b))
print(rows, sum(a * b for a, b in rows))
rest = sys.stdin.read().split()
print(rest, sys.argv[1:], __name__, file=sys.stdout)
sys.stdout.write("no end")
sys.stdout.flush()
print()
