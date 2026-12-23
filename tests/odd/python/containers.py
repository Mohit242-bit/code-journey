import copy
import heapq
from collections import ChainMap, Counter, OrderedDict, defaultdict, deque, namedtuple

nums = [5, 3, 8, 1]
nums.sort()
nums.insert(1, 9)
nums += [7, 7]
nums[1:3] = [0, 0, 0]
del nums[0], nums[-1]
nums[-1] *= 2
nums.remove(8)
print(nums, nums[::-1], nums.pop(0), nums.index(14), nums * 2)
words = defaultdict(list)
for w in "one two three four five".split():
    words[len(w)].append(w)
print(dict(words), words[9], len(words))
c = Counter("mississippi")
c["m"] += 5
c.update("mm")
print(c.most_common(2), c["z"])
d = {"b": 1, "a": {"x": [1, 2]}}
e, f = copy.copy(d), copy.deepcopy(d)
d["a"]["x"].append(3)
d.setdefault("c", []).append(4)
d |= {"b": 2}
print(d, e, f, d.pop("zz", None), sorted(d), [*d], {**f, "q": 0})
q = deque([1, 2, 3], maxlen=3)
q.append(4)
q.appendleft(0)
q.rotate(1)
print(q, list(q)[1])
h = []
for n in (5, 1, 4, 2):
    heapq.heappush(h, n)
print([heapq.heappop(h) for _ in range(len(h))])
s = {1, 2, 3}
s.add(9)
s.discard(1)
s ^= {2, 5}
print(sorted(s), s >= {3}, frozenset(s) & {9, 3} == {9, 3})
o = OrderedDict(a=1, b=2)
o.move_to_end("a")
Pt = namedtuple("Pt", "x y")
print(o, ChainMap({"a": 1}, {"b": 2})["b"], Pt(1, 2)._asdict())
m = [[0] * 3 for _ in range(2)]
m[1][2] = 5
(x, y), [z, *_] = (1, 2), "abc"
m[0][1], x = x, m[1][2]
print(m, x, y, z)
big = list(range(5000))
big[2500] = -1
big.append(big[2500])
print(len(big), sum(big), big[-3:], (1,), (), {}, set())
b = bytearray(b"abc")
b[0] += 1
print(b, memoryview(b)[1], b"x" * 3, 10**40, 1e100, -0.0, 1j, float("inf"), 3 // -2, -7 % 3, True + 1)
