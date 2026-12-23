# OUT 8 - base and exponent are changed at the call
def power(base, exponent):
    r = 1
    for _ in range(exponent):
        r *= base
    return r


print(power(3, 2))  # CAUSE
