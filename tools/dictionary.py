"""Convert FreeDict eng-rus 2025.11.23 TEI into a compact word index."""
import json
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

words = {}
for _, entry in ET.iterparse(sys.argv[1]):
    if not entry.tag.endswith('}entry'):
        continue
    word = entry.findtext('{*}form/{*}orth', '').lower()
    if re.fullmatch("[a-z]+(?:[-'][a-z]+)*", word):
        values = words.setdefault(word, [])
        for quote in entry.findall('.//{*}quote'):
            value = ''.join(quote.itertext()).replace('\u0301', '').strip()
            if value and value not in values and len(values) < 6:
                values.append(value)
    entry.clear()
words = {k:v for k,v in words.items() if v}
Path('android/app/src/main/assets/words.json').write_text(json.dumps(words, ensure_ascii=False, separators=(',', ':')), encoding='utf8')
print(len(words), 'entries')

