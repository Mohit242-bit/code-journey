# OUT 90.0 - the discount has the wrong sign
def discount(price, percent):
    return price * percent / 100


def pay(price, percent):
    cut = discount(price, percent)
    return price + cut  # CAUSE


print(pay(100, 10))
