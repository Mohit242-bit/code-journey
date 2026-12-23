# One row has a column less
import csv
import io

TEXT = """name,city,age
Ann,Rome,30
Bob,41
Cid,Oslo,22
"""


def ages(text):
    rows = csv.reader(io.StringIO(text))  # CAUSE
    next(rows)
    return [int(r[2]) for r in rows]


print(ages(TEXT))
