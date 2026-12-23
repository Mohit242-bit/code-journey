# Day and month are changed in one entry
from datetime import datetime

birthdays = {
    "Ann": "12.03.1990",
    "Bob": "03.25.1988",  # CAUSE
}


def age(name, year):
    day = datetime.strptime(birthdays[name], "%d.%m.%Y")
    return year - day.year


for person in birthdays:
    print(person, age(person, 2024))
