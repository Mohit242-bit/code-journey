# The check in withdraw() stops the program. The bad amount comes from the table
class Account:
    def __init__(self, balance):
        self.balance = balance

    def withdraw(self, amount):
        if amount > self.balance:
            raise ValueError("not enough money")
        self.balance -= amount


orders = {
    "rent": 500,
    "food": 6000,  # CAUSE
    "bus": 40,
}
account = Account(1000)
for name in orders:
    account.withdraw(orders[name])
print(account.balance)
