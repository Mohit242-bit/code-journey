# The average of every class. One class has no marks yet.
def average(marks):
    total = 0
    for mark in marks:
        total += mark
    return total / len(marks)


def read(text):
    classes = {}
    for line in text.splitlines():
        name, marks = line.split(":")
        classes[name] = [int(m) for m in marks.split()]
    return classes


school = read("1a: 2 3 1\n1b:\n1c: 4 2")
for name in school:
    print(name, average(school[name]))
