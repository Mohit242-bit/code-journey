import sys


def main():
    print("before")
    try:
        sys.exit(0)
    finally:
        print("cleaning")


main()
print("never")
