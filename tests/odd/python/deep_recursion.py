def depth(n):
    if n == 0:
        return 0
    return 1 + depth(n - 1)


def flat(x):
    return [z for y in x for z in flat(y)] if isinstance(x, list) else [x]


print(depth(900), flat([1, [2, [3, [4]]], []]))
