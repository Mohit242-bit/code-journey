# "list" is not the function any more
def unique(values):
    list = []  # CAUSE
    for v in values:
        if v not in list:
            list.append(v)
    return list


def both(a, b):
    sum = a + b
    return sum


list = unique([1, 1, 2])
print(both(1, 2))
print(list(range(3)))
