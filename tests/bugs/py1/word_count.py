# OUT "the 3" - big letters are counted alone
def count(text):
    words = {}
    for w in text.split():  # CAUSE
        words[w] = words.get(w, 0) + 1
    return words


c = count("The cat and the dog and the bird")
print("the", c["the"])
