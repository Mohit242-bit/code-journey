# The loop never comes to an end for some values
def search(a, x):
    lo, hi = 0, len(a)
    while lo < hi:  # CAUSE
        mid = (lo + hi) // 2
        if a[mid] < x:
            lo = mid
        else:
            hi = mid
    return lo


print(search([1, 3, 5, 7], 7))
