# The key is written in another way
stock = {}
for line in ["apple 3", "Pear 5", "plum 0"]:  # CAUSE
    name, n = line.split()
    stock[name] = int(n)

order = ["apple", "pear"]
for item in order:
    stock[item] -= 1
print(stock)
