# OUT "6 3" - a generator can only be read one time
def numbers():
    for i in range(1, 4):
        yield i


n = numbers()  # CAUSE
total = sum(n)
biggest = max(n, default=0)
print(total, biggest)
