# The answer has another form for one user
import json

ANSWER = """
[
  {"id": 1, "address": {"city": "Rome"}},
  {"id": 2, "address": null}
]
"""


def cities(text):
    out = []
    for user in json.loads(text):
        out.append(user["address"]["city"])  # CAUSE
    return out


print(cities(ANSWER))
