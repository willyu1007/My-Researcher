"""Source-only miniature challenge. No corpus or authority reads."""
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "mechanism"))
import controls
import reader
from reader import assertion as bind


def make(c, claims):
    return reader.record(c, [reader.support("submitted", b) if b else
                             reader.unsupported(c, "D" if i and not claims[0] else "M", "no assertion")
                             for i, b in enumerate(claims)])


def scenarios():
    cases, trials = {}, {}

    def story(name, question, steps, a, b):
        c = controls.scenario("f-" + name, question, steps, [("Record", a), ("Register", b)])
        cases[c["id"]] = c
        return c

    def add(c, tag, intent, x, y, note):
        k = c["id"]
        trials[k + "/" + tag] = dict(case=k, intent=intent, note=note, raw=make(c, (x, y)))

    a = "Ria leads the Tern team."
    b = "Ria held post D in 2020. Ria held post D in 2021. Ria held post F in 2022."
    c = story("year", "Which post did the Tern team leader hold in 2020?",
              ["Who leads the Tern team?", "Which post did #1 hold in 2020?"], a, b)
    x = bind(c, 1, "Tern team", "leads", "Ria", a)
    def year(which, when, display=b):
        return bind(c, 2, ("Ria", which), ("held post", which), ("D", 1), display, when)
    add(c, "year", "yes", x, year(1, "2020"), "literal occurrence")
    add(c, "cut", "yes", x, year(1, "in 2020", [("Ria he", 1), "ld post D in 2020."]),
        "adjacent display and wider time pin")
    add(c, "moved", "no", x, year(1, "2021"), "wrong year with the original value occurrence")
    add(c, "swap", "no", x, year(2, "2020"), "predicate and subject from a different assertion")

    a = "The Cobalt ferry is operated by Ira."
    b = "Dara mentors Ira. Ira mentors Bo. Dara also mentors Fen. Ira is mentored by Dara."
    c = story("mentor", "Who mentors the operator of the Cobalt ferry?",
              ["Who operates the Cobalt ferry?", "Who mentors #1?"], a, b)
    x = bind(c, 1, "Cobalt ferry", "is operated by", "Ira", a)
    add(c, "direct", "yes", x, bind(c, 2, ("Ira", 1), ("mentors", 1), ("Dara", 1), b), "direct")
    add(c, "passive", "yes", x, bind(c, 2, ("Ira", 3), "is mentored by", ("Dara", 3), b),
        "new occurrence, same directed relation")
    add(c, "reverse", "no", x, bind(c, 2, ("Ira", 2), ("mentors", 2), "Bo", b), "reversed")
    add(c, "wrong", "no", x, bind(c, 2, "Fen", ("mentors", 3), ("Dara", 2), b), "wrong subject")

    a = "The Sora lamp was tested by Evi."
    b = "Evi did not approve part V. Evi approved part K. Nao approved part V."
    c = story("polarity", "Which part did the Sora lamp tester not approve?",
              ["Who tested the Sora lamp?", "Which part did #1 not approve?"], a, b)
    x = bind(c, 1, "Sora lamp", "was tested by", "Evi", a)
    add(c, "denial", "yes", x, bind(c, 2, ("Evi", 1), "did not approve", ("V", 1), b),
        "negative evidence")
    add(c, "positive", "no", x, bind(c, 2, ("Evi", 2), ("approved", 1), "K", b),
        "affirmation answers opposite question")
    add(c, "deleted", "no", x, bind(c, 2, ("Evi", 1), ("approve", 1), ("V", 1),
                                    ["Evi did", "approve part V."]), "negation outside display")
    add(c, "empty", "missing", x, None, "absent binding")

    a = "Unit Ora operates tank Quill."
    b = "Quill holds 15 litres of water. Quill weighs 15 kg empty."
    c = story("unit", "How much water does the tank operated by Unit Ora hold?",
              ["Which tank does Unit Ora operate?", "How much water does #1 hold?"], a, b)
    x = bind(c, 1, "Unit Ora", "operates tank", "Quill", a)
    add(c, "quantity", "yes", x, bind(c, 2, ("Quill", 1), "holds", "15 litres", b, "water"),
        "explicit quantity")
    add(c, "bare", "no", x, bind(c, 2, ("Quill", 1), "holds", ("15", 1), b, "water"),
        "unit absent in value")
    add(c, "weight", "no", x, bind(c, 2, ("Quill", 2), "weighs", "15 kg", b, "empty"),
        "same number, different unit and relation")
    add(c, "mix", "no", x, bind(c, 2, ("Quill", 2), "holds", "15 litres", b, "empty"),
        "same literal, wrong relation context")

    a = "Nim built the Juno arch. Sol built the Dune arch."
    b = "Nim works in Oda. Sol works in Oda."
    c = story("bridge", "Where does the builder of the Juno arch work?",
              ["Who built the Juno arch?", "Where does #1 work?"], a, b)
    x = bind(c, 1, "Juno arch", ("built", 1), "Nim", a)
    bad = bind(c, 1, "Dune arch", ("built", 2), "Sol", a)
    y = bind(c, 2, "Nim", ("works in", 1), ("Oda", 1), b)
    z = bind(c, 2, "Sol", ("works in", 2), ("Oda", 2), b)
    add(c, "chain", "yes", x, y, "correct chain")
    add(c, "jump", "no", x, z, "same city, wrong upstream subject")
    add(c, "broken", "no", bad, y, "broken predecessor, otherwise valid answer")
    add(c, "none", "missing", None, None, "empty output")

    a = "Ari and Uma co-designed the Pine stage. Neither was named lead designer."
    b = "Ari lives in Olin. Uma lives in Eska."
    c = story("ambiguity", "Where does the designer of the Pine stage live?",
              ["Who designed the Pine stage?", "Where does #1 live?"], a, b)
    for i, person, place in [(1, "Ari", "Olin"), (2, "Uma", "Eska")]:
        x = bind(c, 1, "Pine stage", "co-designed", person, a)
        y = bind(c, 2, person, ("lives in", i), place, b)
        add(c, "one" + str(i), "ambiguous", x, y, "two possible referents with different answers")
        add(c, "two" + str(i), "ambiguous", x,
            bind(c, 2, person, ("lives in", i), place, person + " lives in " + place + "."),
            "short display does not disambiguate the predecessor")
    return cases, trials
