# OUT 0.3 - the interest is counted two times
class Bank:
    def __init__(self):
        self.money = 0

    def interest(self, rate):
        self.money += self.money * rate


b = Bank()
b.money = 0.25
b.interest(0.2)
b.interest(0.2)  # CAUSE
print(b.money)
