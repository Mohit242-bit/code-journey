# The numbers of the file are never changed into numbers
lines = "3\n4\n5".split("\n")
values = []
for line in lines:
    values.append(line)  # CAUSE
print(sum(values) / len(values))
