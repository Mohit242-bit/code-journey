import json
import os
import tempfile

with tempfile.TemporaryDirectory() as d:
    p = os.path.join(d, "a.json")
    with open(p, "w") as f:
        json.dump({"n": [1, 2], "t": "x"}, f)
    with open(p) as f:
        data = json.load(f)
    with open(p) as f:
        for line in f:
            print(line)
print(data["n"][1], os.path.exists(p))
