"""Build the bundled EN/RU index from FreeDict TEI and the OpenRussian TSV backup."""
import csv
import json
import os
import re
import sys
import xml.etree.ElementTree as ET
from collections import defaultdict
from pathlib import Path

TOOLS = Path(__file__).parent
ASSETS = TOOLS.parent / "android/app/src/main/assets"
EN = re.compile(r"[a-z]+(?:[-'][a-z]+)*(?: [a-z]+(?:[-'][a-z]+)*){0,3}")
RU = re.compile("[а-яё-]+")
priority = json.loads((TOOLS / "priority.json").read_text(encoding="utf-8"))


def clean(value):
    value = value.replace("\u0301", "").replace("’", "'")
    value = re.sub(r"\[\[(?:[^\[\]|]*\|)?([^\[\]]+)\]\]", r"\1", value)
    value = " ".join(value.split())
    if not re.search("[а-яё]", value, re.I) or re.search(r"^-|-$|[\[\]|{}<>#=]", value):
        return ""
    return value if len(value) <= 64 else ""


def russian_key(word):
    return word.lower().replace("ё", "е")


def read_freedict(path):
    senses = defaultdict(lambda: defaultdict(list))
    for _, entry in ET.iterparse(path):
        if not entry.tag.endswith("}entry"):
            continue
        spelling = entry.findtext("{*}form/{*}orth", "").replace("’", "'")
        key = spelling.lower()
        pos = entry.findtext("{*}gramGrp/{*}pos", "")
        if EN.fullmatch(key) and pos not in ("prefix", "suffix", "symbol"):
            if spelling.isupper() or pos == "pn":
                pos = "name"
            for quote in entry.findall('.//{*}cit[@type="trans"]/{*}quote'):
                value = clean("".join(quote.itertext()))
                if value:
                    senses[key][pos].append(value)
        entry.clear()
    return senses


def read_openrussian(folder):
    reverse = defaultdict(dict)
    forms = defaultdict(set)
    adjective_forms = {}
    tables = [("verbs", "v", 6), ("nouns", "n", 10), ("adjectives", "adj", 4), ("others", "", 4)]
    for file, pos, start in tables:
        with (folder / (file + ".csv")).open(encoding="utf-8") as src:
            rows = csv.reader(src, delimiter="\t", quoting=csv.QUOTE_NONE)
            next(rows)
            for rank, row in enumerate(rows):
                if len(row) < 4 or not RU.fullmatch(row[0]):
                    continue
                word = row[0]
                base = russian_key(word)
                for column in row[start:]:
                    for form in re.split(r"[,;/]\s*", column.replace("'", "")):
                        if RU.fullmatch(form) and russian_key(form) != base:
                            forms[base].add(russian_key(form))
                # Phrase entries can use a feminine or neuter adjective, e.g. летучая мышь.
                if pos == "adj":
                    for column in (16, 22):
                        if len(row) <= column:
                            continue
                        key = russian_key(row[column].replace("'", ""))
                        if RU.fullmatch(key):
                            adjective_forms[key] = base
                for index, part in enumerate(re.split("[,;]", row[2])):
                    term = part.strip()
                    if pos == "v":
                        term = term.removeprefix("to ")
                    if len(term) > 2 and EN.fullmatch(term):
                        reverse[term].setdefault(base, (index, rank, pos, word))
    for key, base in adjective_forms.items():
        if key not in forms:
            forms[key] = (forms[base] | {base}) - {key}
    return reverse, forms


def regular(word, parts, irregular):
    if " " in word or len(word) < 3 or not word.isalpha():
        return
    y = re.search("[^aeiou]y$", word)
    if "v" in parts or ("n" in parts and not irregular):
        plural = word + ("es" if re.search("(s|sh|ch|x|z)$", word) else "s")
        yield word[:-1] + "ies" if y else plural
    double = re.search(r"^[^aeiou]*[aeiou][bcdfgklmnprstz]$", word) or word in (
        "admit", "prefer", "occur", "regret", "control", "begin", "forget", "permit", "travel"
    )
    stem = word + word[-1] if double else word
    if "v" in parts:
        if not irregular or word in ("burn", "dream", "learn", "smell", "lie", "hang", "show", "shine"):
            yield word[:-1] + "ied" if y else stem + ("d" if word.endswith("e") else "ed")
        if word.endswith("ie"):
            yield word[:-2] + "ying"
        elif word.endswith("e") and not word.endswith(("ee", "ye", "oe")):
            yield word[:-1] + "ing"
        else:
            yield stem + "ing"
        if word == "travel":
            yield "traveling"
            yield "traveled"
    if not irregular and "adj" in parts and (len(word) < 7 or y):
        root = word[:-1] + "i" if y else stem.removesuffix("e")
        yield root + "er"
        yield root + "est"


def build(tei, folder):
    senses = read_freedict(tei)
    reverse, forms = read_openrussian(folder)
    words, aliases, weak = {}, {}, []
    irregular = {}
    for row in (TOOLS / "irregular.txt").read_text().splitlines():
        base, *variants = row.split()
        irregular[base] = variants
    for word in sorted(senses.keys() | reverse.keys() | priority.keys()):
        parts, other = senses.get(word, {}), reverse.get(word, {})
        if len(parts) > 1:
            parts.pop("name", None)
        if word in priority:
            words[word] = priority[word].split("|")
        elif parts:
            # Cover all parts of speech before adding rare meanings of the first one.
            ranked = {}
            for values in parts.values():
                for i, value in enumerate(dict.fromkeys(values)):
                    key = russian_key(value)
                    support = other.get(key)
                    score = i + 0.1 * len(value.split())
                    if support:
                        index, rank, _, _ = support
                        score = i * 0.25 + min(index, 4) + min(rank / 3000, 3) - 5
                    if key not in ranked or score < ranked[key][0]:
                        ranked[key] = (score, value)
            words[word] = [value for _, value in sorted(ranked.values())[:14]]
            if "name" in parts:
                weak.append(word)
        else:
            # Reverse lookups are weaker evidence. Only use short, direct head translations.
            candidates = sorted(item for item in other.values() if item[0] == 0)
            if not candidates:
                continue
            words[word] = [item[3] for item in candidates[:4]]
            parts = {item[2] for item in candidates}
            weak.append(word)
        for form in regular(word, parts, word in irregular):
            # A generated comparative can collide with an unrelated noun (fore → forest).
            if form.endswith(("er", "est")) and (form in senses or form in priority):
                continue
            aliases.setdefault(form, word)

    for base, variants in irregular.items():
        if base in words:
            for form in variants:
                aliases[form] = base

    # Store only the endings relative to the longest common prefix. Irregular forms
    # can have an empty prefix. Match complete words, never substrings of subtitles.
    needed = {russian_key(t) for values in words.values() for v in values for t in v.split()}
    patterns = {}
    for key in sorted(needed & forms.keys()):
        variants = sorted(forms[key])
        prefix = os.path.commonprefix([key, *variants])
        patterns[key] = prefix + "|" + "|".join(f[len(prefix):] for f in variants) + "|"
    data = dict(words=words, aliases=aliases, forms=patterns, weak=weak, priority=list(priority))
    (ASSETS / "words.json").write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(len(words), "entries including", sum(" " in k for k in words), "phrases,",
          sum(map(len, words.values())), "meanings,", len(aliases.keys() - words.keys()), "extra English forms,",
          sum(len(forms[k]) for k in patterns), "Russian forms")


if __name__ == "__main__":
    build(Path(sys.argv[1]), Path(sys.argv[2]))
