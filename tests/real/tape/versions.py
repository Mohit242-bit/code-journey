# Uses the library packaging (its files are copied beside this one)
from packaging.version import Version
from packaging.specifiers import SpecifierSet
from packaging.requirements import Requirement

names = ['1.0', '1.0.post1', '1.0a2', '1.0.dev3', '1.0rc1', '1.10', '1.9', '2!0.1', '1.0+local.2']
print(' < '.join(str(v) for v in sorted(Version(n) for n in names)))
for rule in ['~=1.4.2', '>=1.0,<2', '==1.4.*', '!=1.5', '~=2.2']:
    print(rule, [v for v in ['1.4.1', '1.4.2', '1.4.9', '1.5', '2.0', '2.3'] if v in SpecifierSet(rule)])
r = Requirement('shop[web,db]>=1.2; python_version < "3.9"')
print(r.name, sorted(r.extras), r.specifier, r.marker, r.marker.evaluate({'python_version': '3.12'}))
print(Version('1.0') == Version('1.0.0'), Version('1.2.3rc4').is_prerelease, Version('1.2.3').release)
