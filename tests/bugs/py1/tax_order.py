# OUT 108.0 - the tax is taken before the discount is used
class Cart:
    def __init__(self):
        self.lines = []

    def add(self, name, price, n=1):
        self.lines.append({"name": name, "price": price, "n": n})

    def total(self):
        s = 0
        for line in self.lines:
            s += line["price"] + line["n"]  # CAUSE
        return s * 1.08


cart = Cart()
cart.add("cup", 20, 2)
cart.add("plate", 30, 2)
print(round(cart.total(), 2))
