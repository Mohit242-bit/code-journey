# Uses the library Jinja2 (its files are copied beside this one)
from jinja2 import Environment

env = Environment(trim_blocks=True, lstrip_blocks=True)
TEXT = """{% macro row(x) %}{{ x.name|title }}: {{ '%.2f'|format(x.price) }}{% endmacro %}
<ul>
{% for i in items|sort(attribute='price', reverse=true) if i.price > 1 %}
  <li>{{ loop.index }} of {{ loop.length }}: {{ row(i) }}{{ ' (last)' if loop.last }}</li>
{% endfor %}
</ul>
{% for n in lazy() %}{{ loop.revindex }}={{ n }} {% endfor %}

{% for pair in names|batch(2, '-') %}{{ pair|join('/') }};{% endfor %}

{{ text|truncate(18) }}
{{ text|wordwrap(12)|indent(2) }}
{% if items|length > 5 %}many{% elif items|length > 2 %}some{% else %}few{% endif %}

{{ 10 - 2 - 3 }} {{ 2 + 3 * 4 }} {{ 7 // 2 }} {{ items|sum(attribute='price') }}
{% for g in items|groupby('kind') %}{{ g.grouper }}:{{ g.list|map(attribute='name')|join(',') }} {% endfor %}

{{ prices|dictsort(false, 'value')|first|first }} {{ '<b>'|e }} {{ missing|default('nothing') }}
"""

ITEMS = [
    {'name': 'green tea', 'price': 3.5, 'kind': 'drink'},
    {'name': 'cup', 'price': 7, 'kind': 'Thing'},
    {'name': 'gum', 'price': 0.5, 'kind': 'food'},
    {'name': 'milk', 'price': 2.25, 'kind': 'drink'},
]


def lazy():
    yield 'x'
    yield 'y'
    yield 'z'


print(env.from_string(TEXT).render(items=ITEMS, lazy=lazy, names=['a', 'b', 'c', 'd', 'e'],
                                   text='the quick brown fox jumps over the lazy dog', prices={'tea': 3, 'cup': 7, 'gum': 1}))
