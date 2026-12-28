# Field Test #010 summary

Runs: 40 (ok 40), dry runs 4; model claude-sonnet-5-5; 2.1.337 (Claude Code)

| | A full list | B names + lookup |
|---|---:|---:|
| input tokens, median | 113,648 | 10,743 |
| input tokens, p90 | 170,799 | 16,134 |
| input tokens, sum | 2,446,775 | 237,023 |
| cache-adjusted input, median | 7,291 | 3,732 |
| cache-adjusted input, p90 | 10,632 | 6,628 |
| cache-adjusted input, sum | 158,533 | 83,860 |
| output tokens, median | 207 | 316 |
| turns (num_turns), median | 2 | 3 |
| model requests (inferred), median | 2 | 3 |
| input per request, median | 56,824 | 3,581 |
| lookups/task, mean | 0.00 | 1.75 |
| wall ms, median | 4,627 | 6,028 |
| correct runs | 18/20 | 18/20 |
| runs with a wrong pick | 0/20 | 0/20 |
| reported cost USD (list) | 0.37 | 0.26 |

| task | kind | tools A/B | in A | in B | B/A | adj A | adj B | requests A/B | lookups | correct A/B | wrong A / B |
|---|---|---|---:|---:|---:|---:|---:|---|---:|---|---|
| t01 | single | 1/1 | 113,579 | 10,773 | 0.095 | 5,683 | 544 | 2/3 | 1 | y/y | – / – |
| t02 | single | 1/1 | 113,593 | 10,745 | 0.095 | 7,208 | 3,774 | 2/3 | 1 | y/y | – / – |
| t03 | single | 1/1 | 113,613 | 9,717 | 0.086 | 7,229 | 2,678 | 2/3 | 1 | y/y | – / – |
| t04 | single | 1/1 | 113,623 | 9,594 | 0.084 | 7,266 | 2,574 | 2/3 | 1 | y/y | – / – |
| t05 | single | 1/1 | 113,659 | 9,765 | 0.086 | 7,336 | 2,766 | 2/3 | 1 | y/y | – / – |
| t06 | single | 1/1 | 113,659 | 9,819 | 0.086 | 7,315 | 2,804 | 2/3 | 1 | y/y | – / – |
| t07 | single | 1/1 | 113,585 | 11,084 | 0.098 | 7,206 | 4,101 | 2/3 | 2 | y/y | – / – |
| t08 | single | 1/1 | 113,679 | 9,821 | 0.086 | 7,349 | 2,829 | 2/3 | 1 | y/y | – / – |
| t09 | multi | 2/2 | 170,799 | 16,134 | 0.094 | 10,632 | 5,233 | 3/4 | 2 | y/y | – / – |
| t10 | multi | 1/1 | 113,637 | 13,605 | 0.120 | 7,238 | 6,628 | 2/3 | 3 | n/n | – / – |
| t11 | multi | 2/2 | 171,491 | 17,397 | 0.101 | 11,511 | 6,373 | 3/4 | 2 | y/y | – / – |
| t12 | multi | 2/2 | 170,857 | 16,429 | 0.096 | 10,736 | 5,431 | 3/4 | 2 | y/y | – / – |
| t13 | multi | 1/1 | 113,635 | 10,493 | 0.092 | 7,259 | 3,475 | 2/3 | 2 | n/n | – / – |
| t14 | multi | 2/2 | 113,862 | 10,485 | 0.092 | 7,719 | 3,720 | 2/3 | 2 | y/y | – / – |
| t15 | similar-name | 1/1 | 113,561 | 10,740 | 0.095 | 7,160 | 3,741 | 2/3 | 1 | y/y | – / – |
| t16 | similar-name | 1/1 | 113,593 | 10,910 | 0.096 | 7,203 | 3,901 | 2/3 | 1 | y/y | – / – |
| t17 | similar-name | 1/1 | 113,579 | 9,906 | 0.087 | 7,182 | 2,870 | 2/3 | 1 | y/y | – / – |
| t18 | similar-name | 1/1 | 113,960 | 10,436 | 0.092 | 7,942 | 3,724 | 2/3 | 1 | y/y | – / – |
| t19 | many | 4/4 | 114,351 | 13,080 | 0.114 | 8,594 | 6,740 | 2/3 | 4 | y/y | – / – |
| t20 | many | 5/5 | 114,460 | 16,090 | 0.141 | 8,763 | 9,956 | 2/3 | 5 | y/y | – / – |

Fit (input tokens = a + b x distinct tools used): A a=116,789 b=3,581; B a=9,576 b=1,468; lines cross at never (B slope <= A slope) (measured range 1-5)

Simple estimate: Ashan 167.9 tok/def, break-even 40.5 lookups; this stack (o200k) 233.5 tok/def, full 32,228, names 665, break-even 135.2 lookups
