# crash
DEFAULTS = {"host": "localhost", "retries": 3}


def load(extra):
    settings = dict(DEFAULTS)
    settings.update(extra)
    return settings


def connect(settings):
    for i in range(settings["retries"]):
        print("try", i, settings["host"])


connect(load({"host": "db", "retries": "5"}))  # CAUSE
