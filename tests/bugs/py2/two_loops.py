# OUT 6 - the inner loop uses the same name
total = 0
for i in range(3):
    for i in range(2):  # CAUSE
        total += 1
    total += i
print(total)
