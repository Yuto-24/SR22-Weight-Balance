"""Compare saved Excel results in memory. Never log aircraft or occupant values."""
import json
import math
from pathlib import Path
import subprocess
import sys
import warnings

import openpyxl

ROOT = Path(__file__).resolve().parents[1]
NODE = """
const {calculate} = require('./web/balance.js');
try {
  const input = JSON.parse(require('node:fs').readFileSync(0,'utf8'));
  console.log(JSON.stringify(calculate(input)));
} catch (error) { process.exit(1); }
"""


def snapshot(sheet):
    return {c.coordinate: c.value for row in sheet.iter_rows(max_row=21, max_col=10)
            for c in row if c.value is not None}


def compare(path):
    with warnings.catch_warnings():
        warnings.simplefilter('ignore', UserWarning)
        book = openpyxl.load_workbook(path, read_only=True, data_only=True, keep_links=False)
        try:
            inputs = snapshot(book['INPUT'])
            sheets = [snapshot(book[name]) for name in ['W&B', 'W&B(逆RWY)']]
        finally:
            book.close()
    sheet = sheets[0]
    if inputs['E12'] not in ('有', '無'):
        raise ValueError
    payload = dict(empty=sheet['F8'], index=sheet['H8'], bagMode='sheet',
                   fuel=inputs['C8'], hours=inputs.get('C9', 0), minutes=inputs.get('D9', 0),
                   burn=inputs.get('E10', ''), taxi='yes' if inputs['E12']=='有' else 'no')
    for i in range(4):
        payload['seat'+str(i)] = sheet['F'+str(i+9)]
    result = subprocess.run(['node', '-e', NODE], input=json.dumps(payload), cwd=ROOT,
                            capture_output=True, text=True, check=True)
    model = json.loads(result.stdout)
    failed = []
    for idx, sheet in enumerate(sheets):
        expected = {'F13': model['bag'], 'E20': model['burn'], 'F17': -model['taxi']}
        for row, n in zip(model['rows'], [16, 19, 21, 14]):
            expected[f'F{n}'] = row['weight']
            expected[f'H{n}'] = row['index']
            if n != 16:
                expected[f'J{n}'] = row['cg']
        for cell, value in expected.items():
            if not math.isclose(sheet[cell], value, rel_tol=0, abs_tol=1e-8):
                failed.append((idx, cell))
    print('28 comparisons, mismatched cells:', failed)
    return not failed


if __name__ == '__main__':
    if len(sys.argv) < 2:
        sys.exit('Specify a local workbook path.')
    ok = True
    for i, source in enumerate(sys.argv[1:], 1):
        print('Workbook', i)
        try:
            ok &= compare(source)
        except Exception as exc:
            print('Comparison unavailable:', type(exc).__name__)
            ok = False
    sys.exit(int(not ok))
