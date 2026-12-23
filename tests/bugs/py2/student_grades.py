# A student without grades
grades = {
    "Ann": [1, 2],
    "Bob": [],  # CAUSE
    "Cid": [3],
}


def average(name):
    g = grades[name]
    return sum(g) / len(g)


for name in grades:
    print(name, average(name))
