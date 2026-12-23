# OUT "[1, 3, 5]" - things are removed while the loop goes through the list
def odd(numbers):
    for n in numbers:
        if n % 2 == 0:
            numbers.remove(n)  # CAUSE
    return numbers


print(odd([1, 2, 4, 3, 5]))
