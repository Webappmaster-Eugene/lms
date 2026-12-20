import 'server-only'
import ExcelJS from 'exceljs'
import { cellFormat, generatedLabel, periodLabel, sections, type Report, type Section } from '@/lib/reports/model'

const money = '#,##0.00" ₽";[Red](#,##0.00" ₽");0.00" ₽"'

export async function makeWorkbook(report: Report, selected: Section[]) {
  const book = new ExcelJS.Workbook()
  book.creator = 'MentorCareer'
  book.created = new Date(report.generatedAt)
  for (const key of selected) {
    const data = report.sheets[key]
    const sheet = book.addWorksheet(sections[key], {
      views: [{ state: 'frozen', ySplit: 3 }],
      pageSetup: { orientation: 'landscape', fitToPage: true, fitToHeight: 0, fitToWidth: 1, printTitlesRow: '1:3' },
    })
    const last = data.columns.length
    const line = (text: string, height: number) => {
      const row = sheet.addRow([text])
      sheet.mergeCells(row.number, 1, row.number, last)
      row.height = height
      const cell = row.getCell(1)
      cell.alignment = { vertical: 'middle', wrapText: true }
      cell.font = { name: 'Calibri', size: 11, color: { argb: 'FF395B51' } }
      return cell
    }
    const header = line(data.title, 28)
    header.font = { name: 'Calibri', size: 16, bold: true, color: { argb: 'FF174D3D' } }
    line(`MentorCareer     ${periodLabel(report.range)}     ${generatedLabel(report)}${report.anonymous ? '     Без имён' : ''}`, 34)
    const titles = sheet.addRow(data.columns.map(c => c.label))
    titles.height = 29
    titles.eachCell((cell, index) => {
      sheet.getColumn(index).width = data.columns[index - 1].width
      cell.alignment = { wrapText: true, vertical: 'middle' }
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF176B56' } }
    })
    for (const entry of data.rows) {
      const row = sheet.addRow([])
      let lines = 1
      data.columns.forEach((column, i) => {
        const cell = row.getCell(i + 1)
        const value = entry.cells[i]
        const format = cellFormat(entry, column, i)
        // Недоверенный текст передаётся только как строка, без формул и внешних гиперссылок.
        if (typeof value === 'string') {
          cell.value = format === 'day' ? new Date(value + 'T00:00:00Z') : value
          if (format === 'day') cell.numFmt = 'dd.mm.yyyy'
          else lines = Math.max(lines, Math.ceil(value.length * 1.15 / column.width))
        } else if (value !== null) {
          cell.value = format === 'money' ? value / 100 : format === 'points' ? value * 100 : value
          cell.numFmt = format === 'money' ? money : format === 'percent' ? '0.0%' : format === 'points' ? '0.0" п. п."' : '#,##0'
        } else cell.value = '-'
        cell.alignment = { vertical: 'middle', wrapText: true, horizontal: format === 'label' ? 'left' : 'right' }
        if (entry.emphasis) cell.font = { bold: true }
        if (entry.emphasis || row.number % 2 === 0) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: entry.emphasis ? 'FFDDF3EA' : 'FFF1F6F4' } }
        }
      })
      row.height = Math.min(405, 17 * lines + 6)
    }
    if (!data.rows.length) line('За этот период данных нет.', 27)
    else if (key !== 'overview' && key !== 'pnl') {
      sheet.autoFilter = { from: { row: 3, column: 1 }, to: { row: data.rows.length + 3, column: last } }
    }
    sheet.addRow([])
    for (const note of [...(data.warnings ?? []), ...data.notes]) line(note, 44)
  }
  return new Uint8Array(await book.xlsx.writeBuffer())
}
