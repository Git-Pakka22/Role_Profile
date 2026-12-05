'use strict';
const ExcelJS = require('exceljs');
const measures = require('./measures');

/**
 * A filled-in example of the complete role profile format, for people to download and copy —
 * everything a creator writes, in the order the portal shows it:
 *
 *   Mission
 *   Key Outcomes numbered 1, 2, 3 …
 *   The table    SN | Technical Skills | Attribute | Outcomes Measurability (3 years) |
 *                Weightage | Sub-Weightage | Assessment Mechanism | Key Outcome No.
 *   Total
 *
 * It is laid out exactly the way lib/importer.js reads a sheet, so reading it back gives a
 * clean profile with no warnings. The content is an example only. The sangh and designation
 * are chosen on the form, and the approvers come from the member records, so the sheet does
 * not carry them.
 */
const EXAMPLE = {
  designation: 'Maintenance Head',
  mission: 'Keep the plant running safely, on plan and within budget.',
  outcomes: [
    'Unplanned downtime below 2%',
    'Zero lost-time safety incidents',
    'Maintenance cost within the approved budget',
  ],
  // The full size of a role profile: 9 technical skills (the most allowed), 3 attributes each.
  // Skill weightages add up to 100; each skill's sub-weightages add up to its weightage.
  skills: [
    { name: 'Preventive Maintenance', weight: 15,
      mechanism: 'Monthly PM compliance report from SAP; breakdown log review',
      measures: ['100% PM schedule in SAP; breakdowns down 20%', '≥95% PM compliance; breakdowns down 35%', '≥98% PM compliance; unplanned downtime below 2%'],
      attributes: [
        ['Planning and scheduling PM in SAP PM module', 5, '1, 3'],
        ['PM checklists and standard work for each machine', 5, '1'],
        ['Lubrication and cleaning schedules', 5, '1'],
      ] },
    { name: 'Breakdown Maintenance', weight: 15,
      mechanism: 'MTTR / MTBF trend from the breakdown register',
      measures: ['MTTR below 4 hours', 'MTTR below 3 hours; MTBF up 20%', 'MTTR below 2 hours; MTBF up 40%'],
      attributes: [
        ['Fault diagnosis and quick restoration', 5, '1'],
        ['Root cause analysis of breakdowns', 5, '1'],
        ['Corrective action closure and recurrence check', 5, '1'],
      ] },
    { name: 'Safety', weight: 10,
      mechanism: 'Safety audit scores; permit and near-miss registers',
      measures: ['100% permits issued for high-risk jobs', 'Monthly safety audits; all near-misses closed in 7 days', 'Zero lost-time incidents for the year'],
      attributes: [
        ['Permit to work and lockout / tagout', 4, '2'],
        ['Safety audits and near-miss reporting', 3, '2'],
        ['Safe use of tools, PPE and machine guarding', 3, '2'],
      ] },
    { name: 'Spares and Inventory', weight: 10,
      mechanism: 'Stock-out log; inventory value against plan',
      measures: ['Critical spares list in place; min-max set in SAP', 'Zero stock-outs of critical spares', 'Inventory value 10% lower with no stock-outs'],
      attributes: [
        ['Critical spares identification and min-max levels', 4, '1, 3'],
        ['Spares indenting and vendor follow-up', 3, '3'],
        ['Repair and reuse of spares', 3, '3'],
      ] },
    { name: 'Maintenance Cost Control', weight: 10,
      mechanism: 'Monthly maintenance cost against budget',
      measures: ['Monthly cost tracked against budget', 'Cost within budget every month', 'Cost 5% below budget'],
      attributes: [
        ['Annual maintenance budget preparation', 4, '3'],
        ['Monthly cost tracking and variance analysis', 3, '3'],
        ['Cost reduction through in-house jobs', 3, '3'],
      ] },
    { name: 'Reliability and Condition Monitoring', weight: 10,
      mechanism: 'Condition monitoring reports; repeat-failure list',
      measures: ['Vibration and thermography on critical machines', 'Predictive alerts acted on within 48 hours', 'No repeat failure on critical machines'],
      attributes: [
        ['Vibration analysis and thermography', 4, '1'],
        ['Critical machine history and failure analysis', 3, '1'],
        ['Reliability improvement projects', 3, '1, 3'],
      ] },
    { name: 'Statutory Compliance and Documentation', weight: 10,
      mechanism: 'Compliance calendar; audit observations',
      measures: ['Compliance calendar in place', 'All statutory inspections on time', 'Zero audit observations'],
      attributes: [
        ['Statutory inspections (boilers, lifts, pressure vessels)', 4, '2'],
        ['Maintenance records and history cards', 3, ''],
        ['Readiness for internal and external audits', 3, '2'],
      ] },
    { name: 'Energy and Utilities', weight: 10,
      mechanism: 'Energy consumption per tonne; utility downtime log',
      measures: ['Energy per tonne measured daily', 'Energy per tonne down 5%', 'Energy per tonne down 10%'],
      attributes: [
        ['Compressed air, steam and water system upkeep', 4, '1'],
        ['Energy monitoring and saving projects', 3, '3'],
        ['Utility availability for production', 3, '1'],
      ] },
    { name: 'Team Leadership', weight: 10,
      mechanism: 'Leader observation; training records; escalation log',
      measures: ['Shift handover checklist in use on every shift', 'Each team member trained on 2 new skills', 'Team runs the plant without escalation for routine faults'],
      attributes: [
        ['Shift planning and handovers', 4, '1'],
        ['Training and skill development of the team', 3, ''],
        ['Clear reporting to leaders', 3, ''],
      ] },
  ],
};

const MAROON = 'FFA3243C';
const BLUE = 'FF1F4E79';
const SAND = 'FFFAE7C1';
const SAND_LIGHT = 'FFFDF3E0';
const GREY = 'FF6B6B6B';
const thin = { style: 'thin', color: { argb: 'FFBFB6A8' } };
const box = { top: thin, left: thin, bottom: thin, right: thin };
// SN, skill, attribute, 3 years, weightage, sub-weightage, assessment mechanism, key outcome no.
const COLS = 10;
const C = { sn: 1, skill: 2, attribute: 3, year1: 4, weight: 7, sub: 8, mechanism: 9, links: 10 };

/** `from` is the first measurability year ("2026-2027"); this year if not given. */
async function build(from = null) {
  const first = measures.fullYear(from) || require('../models/financialYear').yearFor();
  const years = measures.labels(first);

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Pakka Role Profile';
  const ws = wb.addWorksheet('Role Profile', {
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 },
  });
  ws.columns = [
    { width: 6 }, { width: 24 }, { width: 38 }, { width: 24 }, { width: 24 }, { width: 24 },
    { width: 12 }, { width: 14 }, { width: 30 }, { width: 15 },
  ];

  const fill = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
  const left = { horizontal: 'left', vertical: 'middle', wrapText: true, indent: 1 };

  /** A row merged across the whole width. */
  const wide = (row, value, { font, bg, height } = {}) => {
    ws.mergeCells(row, 1, row, COLS);
    const cell = ws.getCell(row, 1);
    cell.value = value;
    cell.alignment = left;
    if (font) cell.font = font;
    if (bg) cell.fill = fill(bg);
    if (height) ws.getRow(row).height = height;
    return cell;
  };
  /** A "Label | value" row: the label across SN–Technical Skills, the value across the rest. */
  const labelled = (row, label, value, { bold = false, note = false, height = 20 } = {}) => {
    ws.mergeCells(row, 1, row, 2);
    ws.mergeCells(row, 3, row, COLS);
    const l = ws.getCell(row, 1);
    l.value = label;
    l.font = { bold: true, color: { argb: MAROON } };
    l.fill = fill(SAND_LIGHT);
    l.alignment = left;
    l.border = box;
    const v = ws.getCell(row, 3);
    v.value = value;
    v.font = note ? { italic: true, color: { argb: GREY } } : (bold ? { bold: true, size: 12 } : {});
    v.alignment = left;
    v.border = box;
    ws.getRow(row).height = height;
  };
  const headerCell = (row, c, value) => {
    const cell = ws.getCell(row, c);
    cell.value = value;
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = fill(MAROON);
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = box;
  };

  let r = 1;

  // Mission.
  labelled(r++, 'Mission', EXAMPLE.mission, { height: 34 });
  r++;

  // Key Outcomes, numbered.
  wide(r, 'Key Outcomes', { font: { bold: true, size: 12, color: { argb: BLUE } }, height: 20 });
  r++;
  EXAMPLE.outcomes.forEach((o, i) => {
    const n = ws.getCell(r, 1);
    n.value = i + 1;
    n.numFmt = '0"."';
    n.font = { bold: true };
    n.alignment = { horizontal: 'center', vertical: 'middle' };
    n.border = box;
    ws.mergeCells(r, 2, r, COLS);
    const v = ws.getCell(r, 2);
    v.value = o;
    v.alignment = left;
    v.border = box;
    ws.getRow(r).height = 20;
    r++;
  });
  r++;

  wide(r, 'Technical Skills, Attributes and Weightage', { font: { bold: true, size: 12, color: { argb: BLUE } }, height: 20 });
  r++;

  // Two header rows: the years sit under "Outcomes Measurability"; the rest span both rows.
  const top = r;
  const sub = r + 1;
  [[C.sn, 'SN'], [C.skill, 'Technical Skills'], [C.attribute, 'Attribute'], [C.weight, 'Weightage'],
    [C.sub, 'Sub-Weightage'], [C.mechanism, 'Assessment Mechanism (LDP)'], [C.links, 'Key Outcome No.']]
    .forEach(([c, label]) => {
      headerCell(top, c, label);
      headerCell(sub, c, label);
      ws.mergeCells(top, c, sub, c);
    });
  for (let c = C.year1; c < C.year1 + 3; c++) headerCell(top, c, `Outcomes Measurability (${measures.span(first)})`);
  ws.mergeCells(top, C.year1, top, C.year1 + 2);
  years.forEach((y, i) => headerCell(sub, C.year1 + i, y));
  ws.getRow(top).height = 22;
  ws.getRow(sub).height = 20;
  r = sub + 1;

  EXAMPLE.skills.forEach((skill, i) => {
    const firstRow = r;
    skill.attributes.forEach(([attribute, weight, links]) => {
      // A single outcome number is written as a number, so Excel does not flag it as text.
      const linkValue = links === '' ? null : (/^\d+$/.test(links) ? Number(links) : links);
      const values = [i + 1, skill.name, attribute, ...skill.measures, skill.weight, weight, skill.mechanism, linkValue];
      values.forEach((v, c) => {
        const cell = ws.getCell(r, c + 1);
        cell.value = v === '' ? null : v;
        cell.border = box;
        const col = c + 1;
        const centred = [C.sn, C.weight, C.sub, C.links].includes(col);
        const topAligned = (col >= C.year1 && col < C.weight) || col === C.mechanism;
        cell.alignment = { vertical: topAligned ? 'top' : 'middle', wrapText: true,
          horizontal: centred ? 'center' : 'left', indent: centred ? 0 : 1 };
        if (col === C.skill) cell.font = { bold: true };
        if (i % 2) cell.fill = fill(SAND_LIGHT);
      });
      ws.getRow(r).height = 32;
      r++;
    });
    // The skill, its number, yearly targets, weight and assessment mechanism span its attributes.
    if (r - 1 > firstRow) {
      [C.sn, C.skill, C.year1, C.year1 + 1, C.year1 + 2, C.weight, C.mechanism]
        .forEach((c) => ws.mergeCells(firstRow, c, r - 1, c));
    }
  });

  ['Total', '', '', '', '', '', 100, 100, '', ''].forEach((v, c) => {
    const cell = ws.getCell(r, c + 1);
    cell.value = v === '' ? null : v;
    cell.font = { bold: true };
    cell.fill = fill(SAND);
    cell.border = box;
    cell.alignment = { horizontal: c === 0 ? 'left' : 'center', vertical: 'middle', indent: c === 0 ? 1 : 0 };
  });
  ws.getRow(r).height = 22;
  r += 2;

  wide(r, 'Example content only — replace it with your own. See the "How to fill" sheet for the rules.',
    { font: { italic: true, color: { argb: GREY } } });

  /* ------------------------------------------------------------ How to fill */
  const help = wb.addWorksheet('How to fill');
  help.columns = [{ width: 30 }, { width: 100 }];
  const rows = [
    ['How to fill this role profile sheet', '', 'title'],
    ['Who uses it', 'RP Creators write role profiles; RP Approvers, the PSP Approver and the LDP Admin review them. Choose the Sangh and Designation on Create Role Profile (portal) or in the chatbot, then upload this sheet (chatbot: Upload Excel). Nothing is saved until you submit.'],
    ['', '', 'gap'],
    ['Section', 'What to write', 'head'],
    ['Mission', 'One or two sentences: why this role exists. Keep "Mission" in the first column and the text beside it.'],
    ['Key Outcomes', 'One numbered outcome per row (1., 2., 3. …). PSP: up to 3. LDP: 3 to 5.'],
    ['', '', 'gap'],
    ['Table column', 'What to write', 'head'],
    ['SN', 'The number of the technical skill: 1 to 9.'],
    ['Technical Skills', 'Up to 9 technical skills. Write each one once; merging its cells over its attributes is fine.'],
    ['Attribute', 'The attributes under that skill, one per row (up to 3 per skill).'],
    ['Outcomes Measurability', `Optional: the measurable target for the skill in each of the three years. Keep the years in the second header row (${years.join(', ')}) — the first one is taken as the starting year.`],
    ['Weightage', 'The skill\'s weight. All skill weights must add up to 100.'],
    ['Sub-Weightage', 'Each attribute\'s weight. A skill\'s sub-weightages must add up to that skill\'s weightage.'],
    ['Assessment Mechanism (LDP)', 'LDP profiles: how the skill is assessed. PSP profiles: leave it blank.'],
    ['Key Outcome No.', 'Optional: only the NUMBERS of the key outcomes the attribute delivers — 1, or 1, 3. Do not copy the outcome text. Blank for none. Linked attributes can be assessed by key outcome.'],
    ['Total', 'End the table with a "Total" row.'],
    ['', '', 'gap'],
    ['Fewer skills?', 'This sample shows the full size: 9 technical skills with 3 attributes each. A profile can have fewer — delete the rows you do not need, then check the weightages still add up to 100 and each skill\'s sub-weightages still match its weightage.'],
  ];
  rows.forEach(([a, b, kind], i) => {
    const row = i + 1;
    if (kind === 'gap') return;
    if (kind === 'title') {
      help.mergeCells(row, 1, row, 2);
      const cell = help.getCell(row, 1);
      cell.value = a;
      cell.font = { bold: true, size: 14, color: { argb: 'FFFFFFFF' } };
      cell.fill = fill(MAROON);
      cell.alignment = left;
      help.getRow(row).height = 26;
      return;
    }
    const ca = help.getCell(row, 1);
    const cb = help.getCell(row, 2);
    ca.value = a;
    cb.value = b;
    ca.alignment = { ...left, vertical: 'top' };
    cb.alignment = { ...left, vertical: 'top' };
    ca.border = box;
    cb.border = box;
    if (kind === 'head') {
      [ca, cb].forEach((c) => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = fill(BLUE); });
    } else {
      ca.font = { bold: true, color: { argb: MAROON } };
      ca.fill = fill(SAND_LIGHT);
    }
  });

  return wb.xlsx.writeBuffer();
}

module.exports = { build, EXAMPLE };
