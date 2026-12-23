# One line of the file has a comma in the number
LINES = [
    "milk;1.20",
    "bread;2,50",  # CAUSE
    "salt;0.40",
]


def read(lines):
    out = {}
    for line in lines:
        name, price = line.split(";")
        out[name] = float(price)
    return out


print(sum(read(LINES).values()))
