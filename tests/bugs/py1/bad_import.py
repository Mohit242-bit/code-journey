# The name of the function is wrong
from math import sqrt


def distance(a, b):
    dx = a[0] - b[0]
    dy = a[1] - b[1]
    return sqr(dx * dx + dy * dy)  # CAUSE


print(distance((0, 0), (3, 4)))
