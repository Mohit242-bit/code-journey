import itertools


def count(n):
    try:
        for i in range(n):
            got = yield i
            if got:
                print("got", got)
    finally:
        print("closed")


def both(a, b):
    yield from a
    x = yield from b
    return x


def ends():
    yield 1
    return "end"


g = count(5)
print(next(g), g.send("hi"), next(g))
g.close()
print(list(both(count(2), ends())))
print(sum(x * x for x in count(4) if x % 2), list(itertools.islice(count(10), 3)))
pairs = zip(count(3), "abc")
print(dict(pairs))
