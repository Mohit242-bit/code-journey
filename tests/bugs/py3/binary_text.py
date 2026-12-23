# OUT "1010"
def to_binary(n):
    out = ""
    while n > 0:
        out = out + str(n % 2)  # CAUSE
        n //= 2
    return out


print(to_binary(10))
