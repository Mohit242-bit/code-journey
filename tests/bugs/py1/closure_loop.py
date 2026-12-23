# OUT "0 1 2" - all functions see the last i
def make():
    out = []
    for i in range(3):
        out.append(lambda: i)  # CAUSE
    return out


print(*[f() for f in make()])
