# OUT "[[1, 0], [0, 0]]" - all rows are the same list
def grid(w, h):
    return [[0] * w] * h  # CAUSE


g = grid(2, 2)
g[0][0] = 1
print(g)
