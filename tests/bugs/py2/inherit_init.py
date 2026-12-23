# The class below forgets to call the constructor above
class Animal:
    def __init__(self, name):
        self.name = name


class Dog(Animal):
    def __init__(self, name, tricks):  # CAUSE
        self.tricks = tricks


d = Dog("Rex", ["sit"])
print(d.name, d.tricks)
