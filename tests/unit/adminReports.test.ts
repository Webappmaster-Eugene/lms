import ExcelJS from 'exceljs'
import { describe, expect, it } from 'vitest'
import { compileReport, type Operation } from '@/server/reports/aggregate'
import { makeWorkbook } from '@/server/reports/xlsx'
import { makePDF } from '@/server/reports/pdf'
import { toKopecks } from '@/lib/reports/entries'
import { display, preset, previousPeriod, rangeError, sectionKeys } from '@/lib/reports/model'

const range = { from: '2024-02-01', to: '2024-02-29' }
const activity = { id: 8, name: '=2+2', joined: '2024-01-03', day: '2024-02-16', logins: 1, minutes: 25, lessons: 1, tasks: 0 }
const paid: Operation = { id: 23, title: 'Пробный', program: 'nodejs', method: 'robokassa', fee: '0,51', kind: 'bootcamp', amount: '22000', day: '2024-02-17' }

describe('отчёты', () => {
  it('календарные границы учитывают високосный февраль и переход в новый год', () => {
    expect(preset('Прошлый месяц','2024-03-05')).toEqual(range)
    expect(preset('Квартал','2024-07-09')).toEqual({ from: '2024-07-01', to: '2024-07-09' })
    expect(previousPeriod(range)).toEqual({ from: '2024-01-01', to: '2024-01-31' })
    expect(previousPeriod({ from: '2024-01-01', to: '2024-01-05' })).toEqual({ from: '2023-12-27', to: '2023-12-31' })
    expect(rangeError({ from: '2024-01-01', to: '2024-12-31' })).toBeNull()
    expect(rangeError({ from: '2024-01-01', to: '2025-01-01' })).toBeTruthy()
    expect(rangeError({ from: '2024-02-30', to: '2024-03-01' })).toBeTruthy()
  })

  it('нулевое значение комиссии отличается от отсутствующего и от неразобранного', () => {
    expect(toKopecks('0.0000')).toBe(0)
    expect(toKopecks('145,70')).toBe(14570)
    for (const raw of [null,'','1.001','-1','1e2']) expect(toKopecks(raw)).toBeNull()
    const report = compileReport(range, [], [{ ...paid, fee: null }], false)
    expect(report.sheets.pnl.warnings?.join(' ')).toContain('комиссию')
    expect(report.sheets.operations.rows[0].cells.slice(3)).toEqual([22000, null, 22000])
    expect(display(-0,'money')).toBe('0,00 ₽')
  })

  it('различает посещение и новый вход, не теряет ученика без занятий и дни без посещений', () => {
    const report = compileReport(range, [activity, { ...activity, day: '2024-02-17', logins: 0 },
      { ...activity, day: null, id: 9, joined: '2024-02-18' }], [], false)
    const { daily, students, overview } = report.sheets
    expect(students.rows).toHaveLength(2)
    expect(students.rows[0].cells.slice(2)).toEqual(['2024-02-17', 2, 1, 50, 2, 0])
    expect(daily.rows).toHaveLength(29)
    expect(daily.rows[16].cells.slice(0,3)).toEqual(['2024-02-17',1,0])
    expect(daily.rows[18].cells[1]).toBe(0)
    expect(overview.rows.find(r => r.cells[0] === 'Посетили платформу')?.cells.slice(1,3)).toEqual([1,0])
    expect(overview.rows[0].cells).toEqual(['Учеников к концу периода',2,1,1])
  })

  it('показывает убыток и не вычисляет маржу при превышении возвратов', () => {
    const report = compileReport(range, [], [paid, { ...paid, kind: 'return', amount: '30000' },
      { ...paid, kind: 'mentor', amount: '1000' }], false)
    expect(report.sheets.months.rows[0].cells).toEqual(['02.2024',1,22000,-30000,-1051,-9051])
    expect(report.sheets.pnl.rows.at(-1)?.cells[1]).toBeNull()
  })

  it('Excel хранит деньги числом в рублях, даты датами, ввод пользователя буквальным текстом', async () => {
    const bytes = await makeWorkbook(compileReport(range, [activity], [paid], false), sectionKeys)
    const book = new ExcelJS.Workbook()
    await book.xlsx.load(bytes.buffer)
    expect(book.worksheets.map(s => s.name)).toEqual(['Сводка','P&L','Ученики','Посещения','Операции','По месяцам'])
    const person = book.worksheets[2].getCell('A4')
    expect(person.value).toBe('=2+2')
    expect(person.formula).toBeUndefined()
    expect(book.worksheets[2].getCell('B4').value).toBeInstanceOf(Date)
    expect(book.worksheets[4].getCell('F4').value).toBe(219.49)
    expect(book.worksheets[4].getCell('F4').numFmt).toContain('₽')
  })

  it('PDF проходит через переносы страниц, длинные русские подписи и пустые таблицы', async () => {
    const sample = Array.from({ length: 95 }, (_, id) => ({ ...activity, id, name: 'Фамилия'.repeat(14) }))
    const bytes = await makePDF(compileReport(range, sample, [], false), sectionKeys)
    expect(Buffer.from(bytes).subarray(0, 5).toString()).toBe('%PDF-')
    expect(Buffer.from(bytes).toString('latin1').match(/\/Type \/Page\b/g)?.length).toBeGreaterThan(6)
  })
})
