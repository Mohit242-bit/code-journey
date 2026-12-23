# OUT "2.5"
def mean(numbers):
    total = 0
    for n in numbers:
        total += n
        return total / len(numbers)  # CAUSE


print(mean([1, 2, 3, 4]))
