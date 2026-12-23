# OUT "[1, 2, 3] [3, 1, 2]" - a second name is not a copy
numbers = [3, 1, 2]
ordered = numbers  # CAUSE
ordered.sort()
print(ordered, numbers)
