# The function for the price prints and does not return
PRICES = {"tea": 3, "jam": 4}


def price(item):
    print("price of", item, "is", PRICES[item])  # CAUSE


total = 0
for item in ["tea", "jam"]:
    total = total + price(item)
print(total)
