# Numbers from a file are texts, the question comes with a number
import json

data = json.loads('{"1": "red", "2": "blue"}')  # CAUSE
wanted = [2, 1]
for w in wanted:
    print(data[w])
