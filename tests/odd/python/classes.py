from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from enum import Enum
from functools import total_ordering
from typing import NamedTuple


class Color(Enum):
    RED = 1
    BLUE = 2


class Shape(ABC):
    made = 0

    def __new__(cls, *args, **kw):
        Shape.made += 1
        return super().__new__(cls)

    def __init__(self, color=Color.RED):
        self.color = color

    @abstractmethod
    def area(self): ...

    def __repr__(self):
        return f"{type(self).__name__}({self.area()}, {self.color.name})"


class Box(Shape):
    __slots__ = ("w", "h")

    def __init__(self, w, h, **kw):
        super().__init__(**kw)
        self.w, self.h = w, h

    def area(self):
        return self.w * self.h

    def __add__(self, other):
        return Box(self.w + other.w, self.h)

    def __eq__(self, other):
        return self.area() == other.area()

    def __hash__(self):
        return hash(self.area())

    def __getitem__(self, i):
        return (self.w, self.h)[i]

    def __len__(self):
        return 2

    def __contains__(self, x):
        return x in (self.w, self.h)

    def __call__(self, k):
        return self.w * k

    def __bool__(self):
        return self.w > 0

    @property
    def wide(self):
        return self.w

    @wide.setter
    def wide(self, v):
        self.w = v

    @staticmethod
    def unit():
        return Box(1, 1)

    @classmethod
    def square(cls, n):
        return cls(n, n, color=Color.BLUE)


@total_ordering
class Version:
    def __init__(self, text):
        self.parts = tuple(int(p) for p in text.split("."))

    def __lt__(self, other):
        return self.parts < other.parts

    def __eq__(self, other):
        return self.parts == other.parts


@dataclass(order=True)
class Item:
    name: str
    price: float = 1.5
    tags: list = field(default_factory=list)

    def __post_init__(self):
        self.tags.append(self.name[0])


class Point(NamedTuple):
    x: int
    y: int = 0


class Private:
    def __init__(self):
        self.__secret = 5
        self.__list = [1]

    def show(self):
        self.__list.append(self.__secret)
        return self.__secret, self.__list


a, b = Box(2, 3), Box.square(4)
print(a, b, a + b, a == Box(3, 2), a[0], len(a), 3 in a, a(10), bool(Box.unit()), Shape.made)
a.wide = 9
a.wide += 1
print(a.wide, a.w, {a, b, Box(4, 4)} == {a, b})
print(max(Version("1.2.10"), Version("1.10.1")).parts, Version("1") >= Version("0.9"))
print(Item("cup"), Item("b") < Item("cup"), Point(3), Point(1, 2)._replace(y=7).y)
print(Private().show(), Color(2), Color["RED"].value)
w, *rest = b
print(w, rest)
