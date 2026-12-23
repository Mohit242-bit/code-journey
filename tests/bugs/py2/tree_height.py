# The empty tree is not handled
class Tree:
    def __init__(self, value, left=None, right=None):
        self.value = value
        self.left = left
        self.right = right


def height(t):
    return 1 + max(height(t.left), height(t.right))  # CAUSE


print(height(Tree(1, Tree(2), Tree(3))))
