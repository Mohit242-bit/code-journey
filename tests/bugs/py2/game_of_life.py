# OUT 3 - negative places go to the other end
def neighbours(grid, r, c):
    n = 0
    for dr in (-1, 0, 1):
        for dc in (-1, 0, 1):
            if (dr or dc) and r + dr < len(grid) and c + dc < len(grid[0]):  # CAUSE
                n += grid[r + dr][c + dc]
    return n


g = [[0, 1, 1], [1, 1, 1], [1, 1, 1]]
print(neighbours(g, 0, 0))
