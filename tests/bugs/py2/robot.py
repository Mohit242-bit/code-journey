# An unknown command
class Robot:
    def __init__(self):
        self.x = 0
        self.moves = {"L": self.left, "R": self.right}

    def left(self):
        self.x -= 1

    def right(self):
        self.x += 1

    def run(self, program):
        for c in program:
            self.moves[c]()


PROGRAM = "LLR RL"  # CAUSE
r = Robot()
r.run(PROGRAM)
print(r.x)
