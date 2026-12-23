# The average of a list that a filter made empty
def above(numbers, limit):
    out = []
    for n in numbers:
        if n > limit:
            out.append(n)
    return out


def average(numbers):
    total = 0
    for n in numbers:
        total += n
    return total / len(numbers)


marks = [4, 7, 9]
limit = 10  # CAUSE
print(average(marks), average(above(marks, limit)))
