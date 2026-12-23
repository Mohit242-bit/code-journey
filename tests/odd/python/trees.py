class Node:
    def __init__(self, key):
        self.key, self.left, self.right = key, None, None


def insert(node, key):
    if node is None:
        return Node(key)
    if key < node.key:
        node.left = insert(node.left, key)
    else:
        node.right = insert(node.right, key)
    return node


def walk(node):
    if node:
        yield from walk(node.left)
        yield node.key
        yield from walk(node.right)


root = None
for k in [5, 2, 8, 1, 9, 3]:
    root = insert(root, k)
print(list(walk(root)))
ring = [1]
ring.append(ring)
a, b = {}, {}
a["b"], b["a"] = b, a
print(ring, len(a["b"]["a"]))
