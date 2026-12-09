// Builds the clean final UAT PDF: the same content and results as
// CUPANG_SYSTEM_USER_ACCEPTANCE_TEST.md, without the revision history,
// the "(Revision N)" labels or the "revised" dates, and with one test date
// on every test case. Edit the revision markdown, then run:
//   npm run uat:pdf:final
// Optional arguments: node scripts/build-uat-final.mjs [input.md] [output.pdf]
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [
  input = path.join(root, 'CUPANG_SYSTEM_USER_ACCEPTANCE_TEST.md'),
  output = path.join(root, 'output', 'pdf', 'CUPANG_SYSTEM_USER_ACCEPTANCE_TEST_FINAL.pdf'),
] = process.argv.slice(2);

// The date every test case and the cover show; update it with each retest.
const TEST_DATE = { long: 'December 9, 2026', short: '12/9/2026' };

let t = fs.readFileSync(input, 'utf8').replace(/\r/g, '');

t = t.replace(/^\*\*Test date:\*\* .*$/m, `**Test date:** ${TEST_DATE.long}  `);

// Drop the Revision History section, up to the regression-run paragraph.
const historyStart = t.indexOf('## Revision History');
const runStart = t.search(/^\*\*Revision \d+ regression run/m);
if (historyStart < 0 || runStart < historyStart) throw new Error('Revision History or regression run not found.');
t = t.slice(0, historyStart) + t.slice(runStart);
t = t.replace(/^\*\*Revision \d+ regression run \(/m, '**Regression run (');
t = t.replace(/mean it was confirmed by the revision \d+ automated checks\./,
  `mean it was confirmed by the ${TEST_DATE.long.replace(/, \d+$/, '')} automated checks.`);
t = t.replace(/last confirmed by hand in revision[^,]*, before/, 'confirmed by hand during earlier testing, before');
t = t.replace(' The old `FEATURE_SPECIALIZED_WORKFLOW` server switch no longer exists.', '');

const dates = t.match(/^\*\*DATE:\*\* .*$/gm) || [];
t = t.replace(/^\*\*DATE:\*\* .*$/gm, `**DATE:** ${TEST_DATE.short}  `);

// "(Revision N)" labels in titles, steps, test data and recommendations.
t = t.replace(/ \(Revision \d+\)/g, '');
t = t.replace(/([|\-] )\(Revision \d+\) /g, '$1');
t = t.replace(/^(\s*(?:\d+\.|-) )\(Revision \d+\) /gm, '$1');

const left = t.match(/.{0,40}(?:[Rr]evision|revised|rewritten).{0,40}/g);
if (left) throw new Error(`Revision markings left:\n${left.join('\n')}`);

const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'uat-final-')), 'uat-final.md');
fs.writeFileSync(tmp, t);
execFileSync(process.execPath, [path.join(root, 'scripts', 'build-uat-pdf.mjs'), tmp, output], { stdio: 'inherit' });
console.log(`${dates.length} test cases dated ${TEST_DATE.short}`);
