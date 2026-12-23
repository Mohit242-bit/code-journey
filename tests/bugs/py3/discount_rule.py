# OUT "81.0"
def price_after(price, member, coupon):
    if member:
        price = price * 0.9
    if coupon:
        price = price - price * 0.01  # CAUSE
    return round(price, 2)


print(price_after(100, True, True))
