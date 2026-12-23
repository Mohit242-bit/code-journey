# list.sort() gives back None
def top(scores, n):
    ordered = scores.sort()  # CAUSE
    return ordered[-n:]


points = [12, 5, 44, 8]
print(top(points, 2))
