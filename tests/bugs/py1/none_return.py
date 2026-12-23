# find() has a way without return
class Person:
    def __init__(self, name, age):
        self.name = name
        self.age = age


def find(people, name):
    for p in people:
        if p.name == name:
            return p


people = [Person("Ann", 30), Person("Bob", 25)]
wanted = "bob"  # CAUSE
person = find(people, wanted)
print(person.age + 1)
