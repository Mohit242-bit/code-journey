# The size is changed far away from the crash
class Config:
    size = 10


def setup(options):
    for key, value in options:
        setattr(Config, key, value)


def table(width):
    return [0] * (width // Config.size)


setup([("color", "red"), ("size", 0)])  # CAUSE
print(len(table(100)))
