import 'server-only'
import pdfMake from 'pdfmake'
import roboto from 'pdfmake/fonts/Roboto.js'
import type { Content, TDocumentDefinitions, TableCell } from 'pdfmake/interfaces'
import { cellFormat, generatedLabel, display, periodLabel, type Report, type Section } from '@/lib/reports/model'

pdfMake.addFonts(roboto)
pdfMake.setUrlAccessPolicy(() => false)
pdfMake.setLocalAccessPolicy(path => Object.values(roboto.Roboto).includes(path))

function reportPage(report: Report, key: Section, index: number): Content {
  const sheet = report.sheets[key]
  const headings = sheet.columns.map((column): TableCell => ({ text: column.label, color: 'white', fillColor: '#176b56', bold: true,
    alignment: column.format === 'label' ? 'left' : 'right' }))
  const rows = sheet.rows.map((row, r) => sheet.columns.map((column, i): TableCell => {
    const value = row.cells[i]
    const format = cellFormat(row, column, i)
    return {
      text: display(value, format), alignment: format === 'label' ? 'left' : 'right',
      bold: !!row.emphasis, color: typeof value === 'number' && value < 0 ? '#943821' : '#17392f',
      fillColor: row.emphasis ? '#ddf3ea' : r % 2 ? '#f2f6f5' : 'white',
    }
  }))
  const padding = key === 'pnl' || key === 'overview' ? 2.5 : 5
  const width = sheet.columns.reduce((sum, c) => sum + c.width, 0)
  return {
    pageBreak: index === 0 ? undefined : 'before',
    stack: [
      { text: sheet.title, fontSize: 20, bold: true, color: '#174d3d' },
      { text: `${periodLabel(report.range)}    ${generatedLabel(report)}${report.anonymous ? '    Без имён' : ''}`, color: '#476159', margin: [0, 3, 0, 12] },
      ...(rows.length ? [{
        table: { headerRows: 1, dontBreakRows: true,
          widths: sheet.columns.map(c => `${100 * c.width / width}%`),
          body: [headings, ...rows] },
        layout: {
          hLineWidth: () => 0, vLineWidth: () => 0,
          paddingTop: () => padding, paddingBottom: () => padding, paddingLeft: () => 6, paddingRight: () => 6,
        },
      }] : [{ text: 'За этот период данных нет.' }]),
      ...[...(sheet.warnings ?? []), ...sheet.notes].map((text): Content => ({ text, color: '#425e55', fontSize: 9, margin: [0, 5, 0, 0] })),
    ],
  }
}

export async function makePDF(report: Report, selected: Section[]) {
  const doc: TDocumentDefinitions = {
    info: { title: `MentorCareer · ${periodLabel(report.range)}`, author: 'MentorCareer' },
    pageSize: 'A4', pageOrientation: 'landscape', pageMargins: [34, 30, 34, 36],
    defaultStyle: { font: 'Roboto', fontSize: 10, lineHeight: 1.12 },
    content: selected.map((key, index) => reportPage(report, key, index)),
    footer: (n, total) => ({
      margin: [34, 8, 34, 0], color: '#425e55', fontSize: 9,
      columns: [{ text: `MentorCareer     ${periodLabel(report.range)}` }, { text: `${n} из ${total}`, alignment: 'right' }],
    }),
  }
  return new Uint8Array(await pdfMake.createPdf(doc).getBuffer())
}
