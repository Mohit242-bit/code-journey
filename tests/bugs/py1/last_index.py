# The loop goes one place too far
def biggest(values):
    best = values[0]
    i = 1
    while i <= len(values):  # CAUSE
        if values[i] > best:
            best = values[i]
        i += 1
    return best


print(biggest([3, 9, 2, 7]))
