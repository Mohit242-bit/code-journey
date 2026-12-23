from functools import lru_cache, partial, reduce, wraps


def counter():
    n = 0

    def up(by=1):
        nonlocal n
        n += by
        return n

    def reset():
        nonlocal n
        n = 0
    return up, reset


def log(f):
    @wraps(f)
    def inner(*args, **kwargs):
        r = f(*args, **kwargs)
        inner.calls += 1
        return r
    inner.calls = 0
    return inner


def repeat(n):
    def deco(f):
        def inner(*a):
            return [f(*a) for _ in range(n)]
        return inner
    return deco


@log
def add(a, b=2, *more, c=3, **rest):
    return a + b + c + sum(more) + len(rest)


@repeat(3)
def hello(name):
    return "hi " + name


@lru_cache(maxsize=None)
def fib(n):
    return n if n < 2 else fib(n - 1) + fib(n - 2)


up, reset = counter()
up()
up(5)
print(up())
reset()
print(up(), add(1), add(1, 2, 3, 4, c=5, d=6), add.calls, add.__name__)
print(hello("Ann"), fib(30), reduce(lambda x, y: x * y, [1, 2, 3, 4]), partial(add, 10)(20))
funcs = [lambda x, i=i: x + i for i in range(3)]
print([f(10) for f in funcs], sorted("banana", key=lambda c: -ord(c)))
total = 0


def grow():
    global total
    total += 1
    if (half := total // 2) > 1:
        return half
    return -half


print([grow() for _ in range(5)], total)
print([(x, y) for x in range(3) for y in range(x) if x + y > 1], {k: [v] for k, v in enumerate("ab")}, {i % 3 for i in range(9)})
