# The last node has no next
class Node:
    def __init__(self, value, next=None):
        self.value = value
        self.next = next


def last(node):
    while node.value != 9:  # CAUSE
        node = node.next
    return node.value


head = Node(1, Node(2, Node(3)))
print(last(head))
