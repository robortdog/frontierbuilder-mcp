# invoice

Invoice line and tax calculations.

The suite has two kinds of test files: `test_*.py` (unit) and `*_test.py` (tax rules, kept
separate for the finance team). Run all of them:

    python -m unittest discover -s tests -p "*test*.py" -v
