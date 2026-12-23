# self is missing in the method
class Counter:
    def __init__(self):
        self.n = 0

    def up():  # CAUSE
        self.n += 1


c = Counter()
c.up()
print(c.n)
