# OUT "bolt 7" - the update goes to the wrong field
from dataclasses import dataclass


@dataclass
class Part:
    name: str
    amount: int
    price: int


def refill(part, n):
    part.price += n  # CAUSE


p = Part("bolt", 2, 5)
refill(p, 5)
print(p.name, p.amount)
