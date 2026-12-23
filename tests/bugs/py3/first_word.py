# crash
def first(text):
    return text.split()[0]


lines = ["hello world", "good day", "   "]  # CAUSE
print([first(x) for x in lines])
