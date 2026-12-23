# One line has a second comma
rows = [
    "Ann,30",
    "Bob,25,Berlin",  # CAUSE
]
ages = {}
for row in rows:
    name, age = row.split(",")
    ages[name] = int(age)
print(ages)
