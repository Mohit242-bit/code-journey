# OUT "[1, 2, 5, 8]" - the inner loop ends one place too early
def bubble(a):
    n = len(a)
    for i in range(n):
        for j in range(n - i - 2):  # CAUSE
            if a[j] > a[j + 1]:
                a[j], a[j + 1] = a[j + 1], a[j]
    return a


print(bubble([5, 2, 8, 1]))
