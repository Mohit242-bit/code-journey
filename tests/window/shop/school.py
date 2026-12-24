def average(marks):
    total = 0
    for m in marks:
        total += m
    return total / len(marks)


students = {"Ann": [1, 2], "Cid": []}
for name in students:
    print(name, average(students[name]))
    if name == "Zoe":
        print("last one")
