# Uses the library markdown-it-py (its files are copied beside this one)
from markdown_it import MarkdownIt

TEXT = """# Shop *list* #

Hello **big** and __wide__ world, see [the page](http://a.b/c_(d) "T") or <http://x.y>.
Snake_case_name stays, 2 * 3 * 4 too.

1. one
2. two
   - x
   - y

- loose

- items

> quote `code`
> more

| name | price |  |
|:-----|------:|--|
| tea  | 3.5   | hot |
| cup  | 7     |

### Sub

```py
x = 1
```

![pic](a.png) and [ref][1]

[1]: http://ref.org 'Ref'
"""
print(MarkdownIt('commonmark').enable('table').render(TEXT))
