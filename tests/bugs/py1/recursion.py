# The check does not catch negative numbers
def countdown(n):
    if n == 0:
        return []
    return [n] + countdown(n - 2)  # CAUSE


print(countdown(5))
