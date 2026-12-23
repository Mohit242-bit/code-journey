# OUT "[[1, 0], [0, 0]]"
def grid(rows, cols):
    return [[0] * cols] * rows  # CAUSE


g = grid(2, 2)
g[0][0] = 1
print(g)
