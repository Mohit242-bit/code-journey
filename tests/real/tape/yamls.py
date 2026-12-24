# Uses the library PyYAML (its files are copied beside this one)
import yaml

TEXT = """
shop: Corner
open: true
items:
  - {name: tea, price: 3.5, tags: [hot, green]}
  - name: cup
    price: 7
    note: |
      two
      lines
  - name: gum
    price: -12
    note: >-
      one long
      line
base: &b {a: 1, b: 2}
more:
  <<: *b
  b: 5
  c: 0x1F
time: 1:30:05
day: 2024-05-06
nothing: ~
"""
data = yaml.load(TEXT, Loader=yaml.SafeLoader)
for key, value in data.items():
    print(key, '=', value)
again = {'a': data['base'], 'b': data['base'], 'list': [[1, 2], {'x': 'yes', 'y': 'a: b'}], 'text': 'two\nlines\n', 'empty': []}
print(yaml.dump(again, sort_keys=False, Dumper=yaml.SafeDumper))
