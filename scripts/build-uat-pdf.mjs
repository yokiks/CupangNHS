// Builds the UAT PDF from CUPANG_SYSTEM_USER_ACCEPTANCE_TEST.md in the layout
// of the school's sample UAT form: one test case per page, bordered tables,
// and a summary page. Edit the markdown, then run:
//   npm run uat:pdf
// Optional arguments: node scripts/build-uat-pdf.mjs [input.md] [output.pdf] [debug.html]
// The markdown must keep its current headings (TEST CASE ID, PRE REQUISITE,
// TEST DATA, TEST CASE SCENARIOS, ### scenario titles, SUMMARY ...).
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { chromium } from '@playwright/test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [
  input = path.join(root, 'CUPANG_SYSTEM_USER_ACCEPTANCE_TEST.md'),
  output = path.join(root, 'output', 'pdf', 'CUPANG_SYSTEM_USER_ACCEPTANCE_TEST.pdf'),
  htmlOut,
] = process.argv.slice(2);
fs.mkdirSync(path.dirname(output), { recursive: true });

const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const inline = s => esc(s)
  .replace(/`([^`]+)`/g, '<span class="val">$1</span>')
  .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  .replace(/\*([^*]+)\*/g, '<em>$1</em>');
const cells = r => r.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());

const text = fs.readFileSync(input, 'utf8').replace(/\r/g, '');
const parts = text.split(/^# (?=TEST CASE ID:|SUMMARY OF USER ACCEPTANCE TEST)/m);
const intro = parts[0];
const tcBlocks = parts.filter(p => p.startsWith('TEST CASE ID:'));
const summaryBlock = parts.find(p => p.startsWith('SUMMARY'));

const field = (block, name) => (block.match(new RegExp(`^\\*\\*${name}:\\*\\*\\s*(.*?)\\s*$`, 'm')) || [])[1] || '';
const section = (block, heading) => {
  const m = block.match(new RegExp(`^## ${heading}\\n([\\s\\S]*?)(?=^## |^# |(?![\\s\\S]))`, 'm'));
  return m ? m[1] : '';
};
const listItems = s => s.split('\n').map(l => l.match(/^(?:\d+\.|-)\s+(.*)$/)).filter(Boolean).map(m => m[1]);
const tableRows = s => s.split('\n').filter(l => l.startsWith('|')).slice(2).map(cells);

// Generic markdown for the intro and the closing recommendation.
const renderLoose = md => {
  let out = '', list = null;
  const lines = md.split('\n');
  const close = () => { if (list) { out += `</${list}>`; list = null; } };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let m;
    if (line.startsWith('|')) {
      close();
      const rows = [];
      while (i < lines.length && lines[i].startsWith('|')) rows.push(lines[i++]);
      i--;
      const [head, , ...body] = rows;
      out += '<table class="grid"><tr>' + cells(head).map(c => `<th>${inline(c)}</th>`).join('') + '</tr>'
        + body.map(r => '<tr>' + cells(r).map(c => `<td>${inline(c)}</td>`).join('') + '</tr>').join('') + '</table>';
    } else if ((m = line.match(/^(#{1,2}) (.*)$/))) { close(); out += `<p class="h${m[1].length}">${inline(m[2])}</p>`; }
    else if ((m = line.match(/^- (.*)$/))) { if (list !== 'ul') { close(); out += '<ul>'; list = 'ul'; } out += `<li>${inline(m[1])}</li>`; }
    else if ((m = line.match(/^\d+\. (.*)$/))) { if (list !== 'ol') { close(); out += '<ol>'; list = 'ol'; } out += `<li>${inline(m[1])}</li>`; }
    else if (!line.trim() || line.trim() === '---') close();
    else { close(); out += `<p>${inline(line.trim())}</p>`; }
  }
  close();
  return out;
};

const renderTestCase = block => {
  const id = block.match(/^TEST CASE ID:\s*(\S+)/)[1];
  const prereqs = listItems(section(block, 'PRE REQUISITE'));
  const dataSection = section(block, 'TEST DATA');
  const [validPart, invalidPart = ''] = dataSection.split(/\*\*Invalid\/alternate entries:\*\*/);
  const testData = [
    { label: 'Valid:', items: listItems(validPart) },
    { label: 'Invalid:', items: listItems(invalidPart) },
  ].filter(d => d.items.length);

  const rowCount = Math.max(prereqs.length, testData.length);
  let side = '';
  for (let r = 0; r < rowCount; r++) {
    const p = prereqs[r];
    const d = testData[r];
    side += '<tr>'
      + (p !== undefined ? `<td class="sn">${r + 1}</td><td>${inline(p)}</td>` : '<td class="sn"></td><td></td>')
      + '<td class="gap"></td>'
      + (d ? `<td class="sn">${r + 1}</td><td><strong>${d.label}</strong><ul class="data">${d.items.map(x => `<li>${inline(x)}</li>`).join('')}</ul></td>`
           : '<td class="sn"></td><td></td>')
      + '</tr>';
  }

  const scenarioRe = /^### (\S+) - (.*)\n([\s\S]*?)(?=^### |(?![\s\S]))/gm;
  const scenarioSection = section(block, 'TEST CASE SCENARIOS');
  let scenarios = '';
  for (const m of scenarioSection.matchAll(scenarioRe)) {
    const rows = tableRows(m[3]);
    scenarios += `<div class="scenario">
      <table class="tcs"><tr><td class="lbl">TEST CASE SCENARIO:</td><td>${inline(m[1])} - ${inline(m[2])}</td></tr></table>
      <table class="steps"><colgroup><col style="width:13%"><col style="width:31%"><col style="width:21%"><col style="width:17%"><col style="width:18%"></colgroup>
      <tr><th>Scenario#</th><th>DETAILS</th><th>EXPECTED RESULT</th><th>ACTUAL RESULT</th><th>REMARKS</th></tr>
      ${rows.map(r => `<tr>${r.map(c => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}
      </table></div>`;
  }

  return `<section class="page">
    <table class="head"><colgroup><col style="width:19%"><col style="width:15%"><col style="width:35%"><col style="width:31%"></colgroup>
      <tr><th>TEST CASE ID</th><th>DATE</th><th>DESCRIPTION</th><th>FUNCTIONALITY</th></tr>
      <tr><td>${esc(id)}</td><td>${inline(field(block, 'DATE'))}</td><td>${inline(field(block, 'DESCRIPTION'))}</td><td>${inline(field(block, 'FUNCTIONALITY'))}</td></tr>
    </table>
    <table class="side"><colgroup><col style="width:6.5%"><col style="width:39%"><col style="width:4.5%"><col style="width:7.5%"><col style="width:42.5%"></colgroup>
      <tr><th class="sn">S#</th><th class="left">PRE REQUISITE</th><td class="gap"></td><th class="sn">S#</th><th>TEST DATA</th></tr>
      ${side}
    </table>
    ${scenarios}
  </section>`;
};

const renderSummary = block => {
  const [tablePart, rest = ''] = block.split(/^## /m).length > 1
    ? [block.slice(0, block.search(/^## /m)), block.slice(block.search(/^## /m))]
    : [block, ''];
  const rows = tableRows(tablePart);
  return `<section class="page summary">
    <p class="sumtitle">SUMMARY OF USER ACCEPTANCE TEST (UAT)</p>
    <table class="sum"><colgroup><col style="width:15%"><col style="width:22%"><col style="width:27%"><col style="width:13%"><col style="width:23%"></colgroup>
      <tr><th>TEST CASE ID</th><th>DESCRIPTION</th><th>FUNCTIONALITY</th><th>CRITICAL<br>(YES/NO)</th><th>TEST RESULT<br>(Accepted /<br>Rejected)</th></tr>
      ${rows.map(r => `<tr>${r.map(c => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}
    </table>
    <div class="loose">${renderLoose(rest)}</div>
  </section>`;
};

const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Cupang System - User Acceptance Test</title><style>
  @page { size: Letter; margin: 1in 1in 0.9in 1in; }
  body { font-family: Arial, Helvetica, sans-serif; font-size: 10.5pt; color: #000; line-height: 1.2; margin: 0; }
  .page { page-break-after: always; }
  .page:last-child { page-break-after: auto; }
  table { border-collapse: collapse; width: 100%; }
  th, td { border: 1px solid #000; padding: 5px 6px; vertical-align: top; text-align: left; }
  th { font-weight: bold; }
  .val { font-family: "Roboto Mono", Consolas, monospace; color: #188038; font-size: 9.5pt; }
  .head { margin-bottom: 26px; }
  .head th { text-align: center; padding: 8px 6px; }
  .head td { vertical-align: bottom; }
  .side { margin-bottom: 26px; }
  .side th { padding: 9px 6px; text-align: center; }
  .side th.sn, .side th.left { text-align: left; }
  .side td { height: 52px; }
  .side td.gap, .side tr td.gap { border: none; }
  .side tr:first-child td.gap { border: none; }
  ul.data { margin: 2px 0 0 0; padding-left: 16px; }
  ul.data li { margin: 1px 0; }
  .scenario { margin-bottom: 24px; }
  .tcs { margin-bottom: 22px; page-break-after: avoid; }
  .tcs td { padding: 9px 7px; }
  .tcs td.lbl { font-weight: bold; width: 32%; }
  .steps th { padding: 8px 6px 14px; }
  .steps td { padding: 8px 6px 14px; }
  .steps tr { page-break-inside: avoid; }
  .sumtitle { font-weight: bold; margin: 18px 0 28px; }
  .sum th { text-align: center; vertical-align: middle; padding: 12px 6px; }
  .sum td { text-align: center; vertical-align: middle; padding: 10px 6px; font-size: 10pt; }
  .sum tr { page-break-inside: avoid; }
  .loose { margin-top: 26px; }
  .cover .title { font-weight: bold; font-size: 15pt; margin: 0 0 4px; }
  .cover .sub { font-weight: bold; margin: 0 0 22px; }
  p { margin: 5px 0; }
  p.h1 { font-weight: bold; font-size: 12pt; margin: 18px 0 8px; }
  p.h2 { font-weight: bold; margin: 16px 0 6px; }
  ul, ol { margin: 4px 0; padding-left: 22px; }
  table.grid { margin: 6px 0 12px; }
  table.grid th { text-align: center; }
</style></head><body>
<section class="page cover">
  <p class="title">CUPANG SYSTEM</p>
  <p class="sub">USER ACCEPTANCE TEST (UAT)</p>
  ${renderLoose(intro.replace(/^# .*\n/gm, ''))}
</section>
${tcBlocks.map(renderTestCase).join('\n')}
${summaryBlock ? renderSummary(summaryBlock.replace(/^SUMMARY.*\n/, '')) : ''}
</body></html>`;

if (htmlOut) fs.writeFileSync(htmlOut, html);
const browser = await chromium.launch();
const tab = await browser.newPage();
await tab.setContent(html, { waitUntil: 'load' });
await tab.pdf({ path: output, format: 'Letter', preferCSSPageSize: true, printBackground: true });
await browser.close();
console.log('wrote', output);
