# OUT -2 - the start value is bigger than all numbers
def biggest(numbers):
    best = 0  # CAUSE
    for n in numbers:
        if n > best:
            best = n
    return best


print(biggest([-5, -2, -9]))
