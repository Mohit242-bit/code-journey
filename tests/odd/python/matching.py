from dataclasses import dataclass


@dataclass
class P:
    x: int
    y: int


def what(v):
    match v:
        case 0:
            return "zero"
        case [a, b]:
            return f"two {a} {b}"
        case [first, *rest]:
            return f"first {first}, then {rest}"
        case {"name": name, **more}:
            return f"{name} {more}"
        case P(x=0, y=y):
            return f"on the line {y}"
        case P() as p if p.x == p.y:
            return "same"
        case str() | bytes():
            return "text"
        case _:
            return "other"


for v in (0, [1, 2], [1, 2, 3], {"name": "Ann", "age": 3}, P(0, 5), P(2, 2), P(1, 2), "a", 1.5):
    print(what(v))
