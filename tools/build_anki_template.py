"""Rebuild the empty Android deck with the official Python package anki==26.11."""

import json
import sqlite3
import tempfile
from pathlib import Path

from anki.collection import Collection


OUT = Path(__file__).resolve().parents[1] / "android/app/src/main/assets/anki-template.anki2"
DECK_ID, MODEL_ID = 1756023401001, 1756023401002
NAME = "eng-video-teacher"


def build(folder):
    source = Path(folder) / "collection.anki2"
    col = Collection(str(source))
    model = col.models.new(NAME + " EN-RU")
    for i, name in enumerate(["Word", "Translation", "Example", "ExampleRU"]):
        field = col.models.new_field(name)
        field["id"] = MODEL_ID + 1 + i
        col.models.add_field(model, field)
    template = col.models.new_template("EN → RU")
    template.update(
        id=MODEL_ID + 5,
        qfmt='<div lang="en">{{Word}}</div>',
        afmt='{{FrontSide}}<hr id="answer"><div lang="ru">{{Translation}}</div>'
             '{{#Example}}<div class="example" lang="en">{{Example}}</div>{{/Example}}'
             '{{#ExampleRU}}<div class="subtitle" lang="ru">{{ExampleRU}}</div>{{/ExampleRU}}',
    )
    col.models.add_template(model, template)
    model["css"] = """
        .card { font: 22px/1.45 sans-serif; text-align: center; padding: 14px; }
        #answer { border: 0; border-top: 1px solid #9381ce; margin: 18px 0; }
        .example { font-size: 19px; margin-top: 24px; }
        .subtitle { font-size: 17px; margin-top: 8px; opacity: .8; }
    """
    col.models.add(model)
    col.close(downgrade=True)

    # Keep only our note type. Stable IDs let later imports match the same deck and fields.
    db = sqlite3.connect(source)
    conf, models, decks = map(json.loads, db.execute("SELECT conf, models, decks FROM col").fetchone())
    note = models[str(model["id"])]
    note.update(id=MODEL_ID, mod=MODEL_ID // 1000, did=DECK_ID)
    decks[str(DECK_ID)] = dict(decks["1"], id=DECK_ID, name=NAME)
    conf.update(curModel=MODEL_ID, curDeck=DECK_ID, activeDecks=[DECK_ID], creationOffset=0)
    db.execute(
        "UPDATE col SET crt=?, mod=?, scm=?, conf=?, models=?, decks=?",
        (DECK_ID // 1000, DECK_ID, DECK_ID, json.dumps(conf, sort_keys=True),
         json.dumps({MODEL_ID: note}, sort_keys=True), json.dumps(decks, sort_keys=True)),
    )
    db.commit()
    db.execute("PRAGMA journal_mode=delete")
    db.execute("VACUUM")
    db.close()
    OUT.write_bytes(source.read_bytes())


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as folder:
        build(folder)
