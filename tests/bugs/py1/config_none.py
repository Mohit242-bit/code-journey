# The setting is not in the file, get() gives None
import json

TEXT = '{"width": 80, "hight": 24}'  # CAUSE


def load():
    return json.loads(TEXT)


def area(config):
    w = config.get("width")
    h = config.get("height")
    return w * h


print(area(load()))
