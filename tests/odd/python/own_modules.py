import helper.shapes as sh
from helper import size, text as tx
from helper.shapes import *

print(sh.area(3), size(4), tx.loud("hi"), area(1), sh.CALLS)
sh.CALLS.append(1)
print(len(sh.CALLS), sh.__name__, tx.__file__.endswith("text.py"))
