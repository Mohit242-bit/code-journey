# OUT "[1, 2]" - the inner list is shared
import copy

start = {"numbers": [1, 2]}
work = copy.copy(start)  # CAUSE
work["numbers"].append(3)
print(start["numbers"])
