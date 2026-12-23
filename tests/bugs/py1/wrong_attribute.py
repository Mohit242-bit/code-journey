# The field has another name in the constructor
class Account:
    def __init__(self, owner, balance):
        self.owner = owner
        self.balence = balance  # CAUSE

    def pay(self, amount):
        self.balance = self.balance - amount


a = Account("Ann", 100)
a.pay(30)
print(a.balance)
