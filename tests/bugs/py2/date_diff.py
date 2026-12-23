# The type of one date is a text
from datetime import date

start = date(2024, 1, 1)
end = "2024-03-01"  # CAUSE


def days(a, b):
    return (b - a).days


print(days(start, end))
