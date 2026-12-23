# A time without minutes
def minutes(text):
    h, m = text.split(":")
    return int(h) * 60 + int(m)


plan = {"start": "9:30", "lunch": "12", "end": "17:00"}  # CAUSE
for name, t in plan.items():
    print(name, minutes(t))
