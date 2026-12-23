# OUT "1 1" - the same list is used for all calls
def add(item, basket=[]):  # CAUSE
    basket.append(item)
    return basket


first = add("milk")
second = add("bread")
print(len(first), len(second))
