"""Built-in class-name -> series_key suggestions.

Grounded in prod classes that already carry keys. Conservative: ambiguous
names return None (surface as verify, never silent).
Mirror: api/src/lib/seriesKeys.js — keep the two in sync.
"""
import re

RULES = [
    # FEI Jumping World Cup NZ League (own scoring, migration 128). First:
    # WC classes are often also called a Grand Prix.
    (re.compile(r'world\s*cup'), 'world-cup-series'),
    (re.compile(r'pony\s*gran?d\s*pr[io]x'), 'pony-grand-prix-series'),
    (re.compile(r'\bgran?d\s*pr[io]x\b'), 'grand-prix-series'),
    (re.compile(r'young\s*rider'), 'young-rider-series'),
    (re.compile(r'junior\s*rider'), 'junior-rider-series'),
    # "Pro Am", "Pro-Am", "Pro Amateur", "Pro-Amateur" (2026-27 class names)
    (re.compile(r'\bpro[-\s]?am(?:ateur)?\b'), 'pro-am-series'),
    # Amateur Rider series only: "Junior/Amateur", "Junior - Amateur" and
    # "Global Amateur Tour" are other series (Python lookbehind must be
    # fixed-width, so the junior prefix is checked in suggest_series_key).
    (re.compile(r'amateur(?!\s*tour)'), 'amateur-rider-series'),
    (re.compile(r'\btertiary\b'), 'tertiary-series'),
    (re.compile(r'premier\s*league'), 'premier-league-series'),
]

YOUNG_HORSE = re.compile(r'young\s*horse|breed(?:ing|ers?)')
JUNIOR_AMATEUR = re.compile(r'junior\s*[-/]?\s*amateur')
YOUNG_AGE = re.compile(r'\b([567])\s*(?:y\.?o\.?|y(?:ea)?rs?\.?[-\s]*old)\b')
YOUNG_SERIES = {'5': 'five-yo-series', '6': 'six-yo-series', '7': 'seven-yo-series'}

LIKE = re.compile(
    r'series|grand\s*pr[io]x|mini\s*prix|pro[-\s]?am|young\s*rider|junior\s*rider'
    r'|amateur|tertiary|premier\s*league|young\s*horse|breed(?:ing|ers?)|futurity'
    r'|equitation|hoyq|top of the south|main-event', re.I)


# The organiser says the class is not a series leg ("(Non ESNZ Series)").
NOT_SERIES = re.compile(
    r'\bnon[-\s]*(?:esnz[-\s]*)?series\b|\bnot\s+(?:an?\s+)?(?:esnz\s+)?series\b|\bno\s+series\b', re.I)

HUNTER = re.compile(r'hoyq|equitation|hunter|\bnational\s*series\b')


def suggest_series_key(class_name):
    n = (class_name or '').lower()
    if not n or NOT_SERIES.search(n):
        return None
    # Show-hunter national series share words like "amateur"/"junior" but
    # belong to a different sport — never map.
    if HUNTER.search(n):
        return None
    for rx, key in RULES:
        if key == 'amateur-rider-series' and JUNIOR_AMATEUR.search(n):
            continue
        if rx.search(n):
            return key
    if YOUNG_HORSE.search(n):
        m = YOUNG_AGE.search(n)
        if m:
            return YOUNG_SERIES[m.group(1)]
    return None


def series_like(class_name):
    n = class_name or ''
    return bool(LIKE.search(n)) and not NOT_SERIES.search(n)
