# The number does not change if it is even
def steps(n):
    count = 0
    while n != 1:  # CAUSE
        if n % 2 == 1:
            n = n - 1
        count += 1
    return count


print(steps(7))
