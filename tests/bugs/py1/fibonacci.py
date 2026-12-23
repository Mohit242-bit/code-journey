# OUT 55 - the start value is wrong
def fib(n, seen={}):
    if n in seen:
        return seen[n]
    if n < 2:
        return 1  # CAUSE
    seen[n] = fib(n - 1) + fib(n - 2)
    return seen[n]


print(fib(10))
