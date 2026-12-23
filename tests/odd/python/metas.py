import inspect
import sys


class Meta(type):
    def __new__(mcs, name, bases, d, **kw):
        d["tag"] = name.lower()
        return super().__new__(mcs, name, bases, d)

    def __call__(cls, *a):
        x = super().__call__(*a)
        x.late = True
        return x


class Base(metaclass=Meta):
    def __init_subclass__(cls, **kw):
        cls.kind = "sub"


class Typed:
    def __set_name__(self, owner, name):
        self.name = "_" + name

    def __get__(self, obj, owner):
        return self if obj is None else getattr(obj, self.name, 0)

    def __set__(self, obj, value):
        setattr(obj, self.name, value * 2)


class A(Base):
    size = Typed()

    def __init__(self, n):
        self.size = n

    def __getattr__(self, name):
        if name.startswith("x"):
            return name.upper()
        raise AttributeError(name)


a = A(4)
print(a.tag, a.late, a.kind, a.size, a.xyz, hasattr(a, "nope"), vars(a))
print(inspect.signature(A.__init__), A.__init__.__name__, sys._getframe().f_lineno)


def show():
    x, y = 1, 2
    return sorted(locals()), eval("x + y"), "x" in dir()


print(show())
exec("z = 5")
print(z, type("Dyn", (), {"v": 1})().v)


def info():
    """Has a text."""
    return info.__doc__


print(info(), (lambda *a, **k: (a, k))(1, b=2))
