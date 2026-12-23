# A value goes through three functions
def defaults():
    return {"size": 0, "color": "red"}  # CAUSE


def merge(a, b):
    out = dict(a)
    for k, v in b.items():
        out[k] = v
    return out


def columns(width, settings):
    return width // settings["size"]


settings = merge(defaults(), {"color": "blue"})
print(columns(80, settings))
