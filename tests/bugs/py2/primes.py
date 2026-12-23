# OUT "[2, 3, 5, 7]" - the range ends too early
def primes(limit):
    out = []
    for n in range(2, limit):
        if all(n % d for d in range(2, int(n ** 0.5))):  # CAUSE
            out.append(n)
    return out


print(primes(10))
