# -*- coding: utf-8 -*-
"""A text at the top."""
from __future__ import annotations

import textwrap

name, n, größe = "Zoë", 3.14159, 180
print(f"{name!r:>8}|{n:.2f}|{n:{'8.3f'}}|{größe=}|{'a' 'b'}")
print("%s %05d %.1f%%" % (name, 42, 99.5), "{0}-{k}".format(1, k=[1, 2]), "ä" + "🎉" * 2, len("🎉"))
lines = """first
  second \\ x
third""".splitlines()
for i, l in enumerate(lines, start=1): print(i, l); last = l
print(last, "a,b;c".replace(";", ",").split(","), " x ".strip(), "abc"[1:], "x" in "xyz")
print(textwrap.dedent("""
    hello
      world
"""), end="")
print("tab\there", 'quote " here', "back\\slash", sep="|")
if (größe > 170 and
        name.startswith("Z")): print("tall")
total = (1 +
         2 +
         3)
print(total, 1 if total > 5 else 2, not total, total == 6 != 7, 1 < total < 10, None is None, ... is Ellipsis)
