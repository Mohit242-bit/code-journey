__all__ = ["area"]
CALLS = []


def area(n):
    CALLS.append(n)
    return n * n
