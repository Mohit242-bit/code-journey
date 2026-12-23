# The closing bracket is compared with the wrong one
PAIRS = {")": "(", "]": "[", "}": "("}  # CAUSE


def check(text):
    stack = []
    for c in text:
        if c in "([{":
            stack.append(c)
        elif c in PAIRS:
            top = stack.pop()
            assert top == PAIRS[c], "brackets do not fit"
    return not stack


print(check("(a[1])"))
print(check("{b}"))
