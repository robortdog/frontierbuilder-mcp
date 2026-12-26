# units

Unit conversion. The conversion tables are generated from `data/units.csv`
into `units/_tables.py` (not committed). Generate them first, then run the tests:

    python tools/gen_tables.py
    python -m unittest discover -s tests -v
