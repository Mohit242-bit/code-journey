# The text is shorter than the loop thinks
def initials(names):
    out = ""
    for n in names:
        out += n[0]
    return out


people = "Ann,Bob,,Cid".split(",")  # CAUSE
print(initials(people))
