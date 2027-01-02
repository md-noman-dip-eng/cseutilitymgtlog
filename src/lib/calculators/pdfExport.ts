import { jsPDF } from 'jspdf';
import type {
  CalcDefinition,
  CalcInputs,
  CalcResult,
  SavedCalculation,
  StandardProfileMeta,
} from './types';
import { ENGINEERING_DISCLAIMER_EN } from './types';

function safeStr(v: unknown): string {
  if (v === null || v === undefined) return '';
  return String(v).replace(/[^\x20-\x7E\u00B0\u00B2\u00B3\u00D7\u00F7\u2126\u03A9\u03A6\u03BC\u03B7\u03B8\u0394\u221A\u2264\u2265\u00B1\u2013\u2014]/g, '');
}

function pdfAscii(v: unknown): string {
  // jsPDF core Helvetica handles standard Latin-1 cleanly; normalize math symbols for crisp PDF rendering
  return String(v ?? '')
    .replace(/×/g, 'x')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/–|—/g, '-')
    .replace(/≤/g, '<=')
    .replace(/≥/g, '>=')
    .replace(/√/g, 'sqrt')
    .replace(/Ω|Ω/g, 'ohm')
    .replace(/μ|µ/g, 'u')
    .replace(/Δ/g, 'Delta ')
    .replace(/Φ/g, 'phi')
    .replace(/η/g, 'eta')
    .replace(/θ/g, 'theta')
    .replace(/ρ/g, 'rho')
    .replace(/α/g, 'alpha')
    .replace(/β/g, 'beta')
    .replace(/π/g, 'pi')
    .replace(/⌈|⌉/g, '')
    .replace(/→/g, '->')
    .replace(/৳/g, 'BDT ')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '');
}

export function exportCalculationPdf(
  calc: CalcDefinition,
  inputs: CalcInputs,
  result: CalcResult,
  profile: StandardProfileMeta,
  userName?: string
): void {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 14;
  const maxW = pageW - margin * 2;
  let y = 14;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageH - 18) {
      doc.addPage();
      y = 14;
    }
  };

  // Header band
  doc.setFillColor(5, 64, 46); // #05402e
  doc.rect(0, 0, pageW, 24, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('CSE Electrical & Electronics Engineering Report', margin, 10.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(pdfAscii(`${calc.titleEn}  |  Profile: ${profile.label}`), margin, 17.5);
  y = 32;

  doc.setTextColor(40, 55, 50);
  doc.setFontSize(8.5);
  const stamp = new Date().toLocaleString('en-GB', { hour12: true });
  doc.text(pdfAscii(`Generated: ${stamp}${userName ? `   |   Engineer / User: ${userName}` : ''}`), margin, y);
  y += 6;
  doc.setDrawColor(0, 153, 77);
  doc.setLineWidth(0.4);
  doc.line(margin, y, pageW - margin, y);
  y += 6;

  // Formula summary
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(5, 64, 46);
  doc.text('Formula Summary', margin, y);
  y += 5;
  doc.setFont('courier', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(20, 35, 30);
  const fLines = doc.splitTextToSize(pdfAscii(result.formulaSummary), maxW);
  doc.text(fLines, margin, y);
  y += fLines.length * 4.5 + 4;

  // Inputs section
  ensureSpace(20);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(5, 64, 46);
  doc.text('Input Parameters', margin, y);
  y += 5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(30, 40, 38);
  for (const field of calc.fields) {
    ensureSpace(6);
    const val = inputs[field.key];
    const unit = field.unit ? ` ${field.unit}` : '';
    let display = String(val ?? '');
    if (field.type === 'select' && field.options) {
      const opt = field.options.find((o) => o.value === display);
      if (opt) display = opt.labelEn;
    }
    doc.text(pdfAscii(`${field.labelEn}:`), margin + 2, y);
    doc.text(pdfAscii(`${display}${unit}`), pageW / 2 + 8, y);
    y += 4.8;
  }
  y += 4;

  // Results section
  ensureSpace(20);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(5, 64, 46);
  doc.text('Calculated Results', margin, y);
  y += 5;
  for (const out of result.outputs) {
    ensureSpace(7);
    if (out.primary) {
      doc.setFillColor(232, 245, 238);
      doc.rect(margin, y - 3.6, maxW, 6, 'F');
      doc.setFont('helvetica', 'bold');
    } else {
      doc.setFont('helvetica', 'normal');
    }
    doc.setFontSize(8.8);
    doc.setTextColor(15, 47, 40);
    doc.text(pdfAscii(out.labelEn), margin + 2, y);
    doc.text(pdfAscii(`${out.value}${out.unit ? ` ${out.unit}` : ''}`), pageW / 2 + 8, y);
    y += 6;
  }
  y += 3;

  // Step-by-step
  if (result.steps.length > 0) {
    ensureSpace(18);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(5, 64, 46);
    doc.text('Step-by-Step Breakdown', margin, y);
    y += 5;
    doc.setFontSize(8.3);
    result.steps.forEach((step, idx) => {
      ensureSpace(14);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(25, 45, 40);
      doc.text(pdfAscii(`${idx + 1}. ${step.title}`), margin + 2, y);
      y += 4.2;
      doc.setFont('courier', 'normal');
      const lines = doc.splitTextToSize(
        pdfAscii(`${step.formula}  =>  ${step.substitution}  =  ${step.result}`),
        maxW - 4
      );
      doc.text(lines, margin + 4, y);
      y += lines.length * 4 + 1.5;
    });
    y += 2;
  }

  // Interpretation
  ensureSpace(14);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(5, 64, 46);
  doc.text('Engineering Interpretation', margin, y);
  y += 5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(30, 40, 38);
  const intLines = doc.splitTextToSize(pdfAscii(result.interpretation), maxW);
  doc.text(intLines, margin, y);
  y += intLines.length * 4.2 + 4;

  // Warnings & references
  if (result.warnings.length > 0) {
    ensureSpace(12);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(180, 90, 10);
    doc.text('Warnings / Checks', margin, y);
    y += 4.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    for (const w of result.warnings) {
      ensureSpace(8);
      const wLines = doc.splitTextToSize(pdfAscii(`- ${w}`), maxW - 2);
      doc.text(wLines, margin + 2, y);
      y += wLines.length * 4;
    }
    y += 3;
  }

  if (result.standardRefs.length > 0) {
    ensureSpace(12);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(5, 64, 46);
    doc.text('Standard References', margin, y);
    y += 4.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(50, 65, 60);
    const refText = result.standardRefs
      .map((r) => `${r.code}${r.edition ? ` (${r.edition})` : ''}${r.clause ? ` ${r.clause}` : ''}${r.note ? ` - ${r.note}` : ''}`)
      .join(' | ');
    const rLines = doc.splitTextToSize(pdfAscii(refText), maxW);
    doc.text(rLines, margin, y);
    y += rLines.length * 3.8 + 4;
  }

  // Footer disclaimer on final page
  ensureSpace(18);
  doc.setDrawColor(190, 210, 200);
  doc.line(margin, pageH - 18, pageW - margin, pageH - 18);
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(7.2);
  doc.setTextColor(95, 110, 105);
  const discLines = doc.splitTextToSize(pdfAscii(`Disclaimer: ${ENGINEERING_DISCLAIMER_EN}`), maxW);
  doc.text(discLines, margin, pageH - 13.5);

  const fileSlug = `${calc.id}-${new Date().toISOString().slice(0, 10)}.pdf`;
  doc.save(fileSlug);
}

function csvCell(v: unknown): string {
  const s = String(v ?? '').replace(/"/g, '""');
  return `"${s}"`;
}

export function exportSingleCalcCsv(
  calc: CalcDefinition,
  inputs: CalcInputs,
  result: CalcResult,
  profile: StandardProfileMeta
): void {
  const rows: string[] = [
    ['Section', 'Parameter', 'Value', 'Unit'].map(csvCell).join(','),
    ['Meta', 'Calculator', calc.titleEn, ''].map(csvCell).join(','),
    ['Meta', 'Standard Profile', profile.label, ''].map(csvCell).join(','),
    ['Meta', 'Timestamp', new Date().toISOString(), ''].map(csvCell).join(','),
    ['Meta', 'Formula', result.formulaSummary, ''].map(csvCell).join(','),
  ];
  for (const f of calc.fields) {
    rows.push(['Input', f.labelEn, inputs[f.key] ?? '', f.unit ?? ''].map(csvCell).join(','));
  }
  for (const o of result.outputs) {
    rows.push(['Output', o.labelEn, o.value, o.unit ?? ''].map(csvCell).join(','));
  }
  rows.push(['Note', 'Interpretation', result.interpretation, ''].map(csvCell).join(','));
  rows.push(['Disclaimer', 'Notice', ENGINEERING_DISCLAIMER_EN, ''].map(csvCell).join(','));
  downloadCsv(`${calc.id}-${new Date().toISOString().slice(0, 10)}.csv`, rows.join('\n'));
}

export function exportHistoryCsv(items: SavedCalculation[]): void {
  const rows: string[] = [
    ['Date', 'Calculator', 'Category', 'Standard', 'Status', 'Primary Results', 'Formula', 'Note'].map(csvCell).join(','),
  ];
  for (const item of items) {
    const primary = item.outputs
      .filter((o) => o.primary)
      .map((o) => `${o.labelEn}: ${o.value}${o.unit ? ` ${o.unit}` : ''}`)
      .join(' | ');
    rows.push(
      [
        item.createdAt,
        item.calcTitle,
        item.category,
        item.standardProfile,
        item.status,
        primary || item.outputs[0]?.value || '',
        item.formulaSummary,
        item.note ?? '',
      ]
        .map(csvCell)
        .join(',')
    );
  }
  downloadCsv(`cse-calc-history-${new Date().toISOString().slice(0, 10)}.csv`, rows.join('\n'));
}

function downloadCsv(filename: string, csvText: string): void {
  const blob = new Blob([`\uFEFF${csvText}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function formatResultForCopy(
  calc: CalcDefinition,
  inputs: CalcInputs,
  result: CalcResult,
  profile: StandardProfileMeta
): string {
  const lines: string[] = [
    `${calc.titleEn} (${profile.label})`,
    `Formula: ${result.formulaSummary}`,
    '',
    'Inputs:',
    ...calc.fields.map((f) => `- ${f.labelEn}: ${inputs[f.key] ?? ''}${f.unit ? ` ${f.unit}` : ''}`),
    '',
    'Results:',
    ...result.outputs.map((o) => `- ${o.labelEn}: ${o.value}${o.unit ? ` ${o.unit}` : ''}`),
    '',
    `Interpretation: ${safeStr(result.interpretation)}`,
    '',
    `Disclaimer: ${ENGINEERING_DISCLAIMER_EN}`,
  ];
  return lines.join('\n');
}
