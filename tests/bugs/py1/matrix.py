# OUT "[[19, 22], [43, 50]]" - the row and the column are changed
def multiply(a, b):
    n = len(a)
    c = [[0 for _ in range(n)] for _ in range(n)]
    for i in range(n):
        for j in range(n):
            for k in range(n):
                c[i][j] += a[i][k] * b[j][k]  # CAUSE
    return c


print(multiply([[1, 2], [3, 4]], [[5, 6], [7, 8]]))
