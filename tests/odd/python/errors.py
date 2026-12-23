import contextlib


class Broken(Exception):
    def __init__(self, code):
        super().__init__(f"code {code}")
        self.code = code


def risky(n):
    try:
        if n == 0:
            return "zero"
        if n == 1:
            raise Broken(7)
        if n == 2:
            return 1 // 0
        if n == 3:
            return [][n]
        return "fine"
    except Broken as e:
        return e.code
    except (ZeroDivisionError, IndexError) as e:
        return type(e).__name__
    else:
        print("never")
    finally:
        print("done", n)


for i in range(5):
    print(risky(i))

for i in range(4):
    try:
        if i == 2:
            continue
        if i == 3:
            break
    finally:
        print("round", i)
else:
    print("not here")


class Room:
    def __enter__(self):
        print("in")
        return self

    def __exit__(self, kind, value, trace):
        print("out", kind and kind.__name__)
        return kind is KeyError


with Room() as r, contextlib.suppress(ValueError):
    int("x")
with Room():
    {}["a"]


@contextlib.contextmanager
def tag(name):
    print("<" + name + ">")
    try:
        yield name.upper()
    finally:
        print("</" + name + ">")


with tag("b") as t:
    print(t)
try:
    try:
        raise ValueError("first")
    except ValueError as e:
        raise RuntimeError("second") from e
except RuntimeError as e:
    print(e, "from", e.__cause__)
try:
    assert 1 == 2, "no"
except AssertionError as e:
    print("assert", e)
x = 5
while True:
    x -= 1
    if x < 0:
        break
    if x % 2:
        continue
    print(x)
else:
    print("never")
