# The function sets its own variable
count = 0


def click():
    count = count + 1  # CAUSE
    return count


click()
click()
print(count)
