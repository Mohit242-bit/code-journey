from datetime import date, timedelta
from decimal import Decimal
from fractions import Fraction
from pathlib import PurePosixPath
import random
import re

random.seed(3)
print(date(2024, 2, 28) + timedelta(days=2), Decimal("0.1") + Decimal("0.2"), Fraction(1, 3) * 3, PurePosixPath("/a") / "b")
m = re.match(r"(\w+)-(\d+)", "ab-12")
print(m.group(1), m[2], re.sub("a", lambda x: x.group().upper(), "banana"))
deck = list(range(6))
random.shuffle(deck)
print(sorted(deck), random.randint(1, 6) in range(1, 7))
