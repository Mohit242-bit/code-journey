# OUT "{'pen': 3, 'cup': 1}"
def count(orders):
    stock = {}
    for name, n in orders:
        stock[name] = n  # CAUSE
    return stock


print(count([("pen", 1), ("cup", 1), ("pen", 2)]))
