# crash
def parse(line):
    name, score = line.split(",")
    return name, int(score)


def report(lines):
    out = {}
    for line in lines:
        name, score = parse(line)
        out[name] = score
    return out


data = ["ann,5", "bob,", "cid,7"]  # CAUSE
print(report(data))
