# OUT "True False" - and and or are changed
def leap(y):
    return y % 4 == 0 and y % 100 != 0 and y % 400 == 0  # CAUSE


print(leap(2024), leap(2023))
