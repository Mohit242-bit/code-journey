# A book is lent that was never added
class Library:
    def __init__(self):
        self.books = {}

    def add(self, title, copies):
        self.books[title] = copies

    def lend(self, title):
        self.books[title] -= 1


lib = Library()
lib.add("Dune", 2)
lib.add("Emma", 1)
wishes = ["Dune", "Ema"]  # CAUSE
for w in wishes:
    lib.lend(w)
print(lib.books)
