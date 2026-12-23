# OUT "70"
class Account:
    def __init__(self, start):
        self.money = start

    def pay(self, n):
        if n > self.money:
            return False
        self.money - n  # CAUSE
        return True


a = Account(100)
a.pay(30)
print(a.money)
