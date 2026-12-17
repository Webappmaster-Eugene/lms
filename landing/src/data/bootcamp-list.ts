import { SITE_URL } from '../config'
import * as node from './bootcamp'
import * as react from './react-next-bootcamp'

export const BOOTCAMPS = [
  {
    name: 'Node.js',
    direction: 'Backend',
    path: node.BOOTCAMP_PATH,
    program: node.PROGRAM_PATH,
    project: 'Напишете API сервиса проката на NestJS. Реализуете бронирование, оплату без двойных списаний и обработку событий.',
    weeks: node.WEEKS,
    preparation: 'До старта есть отдельная неделя подготовки.',
    group: node.GROUP_LIMIT,
    price: node.PRICE.text,
    start: `Старт планируется ${node.START}.`,
  },
  {
    name: 'React + Next.js',
    direction: 'Frontend',
    path: react.BOOTCAMP_PATH,
    program: react.PROGRAM_PATH,
    project: 'Соберёте рабочий кабинет сотрудника на React и витрину с кабинетом клиента на Next.js. Оба интерфейса подключите к API сервиса проката.',
    weeks: react.WEEKS,
    preparation: 'Подготовка входит в первую неделю.',
    group: react.GROUP_LIMIT,
    price: react.PRICE.text,
    start: react.ENROLLMENT_OPEN ? 'Идёт приём заявок.' : 'Набор пока закрыт, дата старта не объявлена.',
  },
]

const url = (path: string) => new URL(path, SITE_URL).href

export const REACT_BRIEF = `[Сравнить буткемпы](${url('/bootcamp/')})

## Буткемп React + Next.js

${react.SUMMARY}

- [Буткемп React + Next.js](${url(react.BOOTCAMP_PATH)})
- [Программа по неделям](${url(react.PROGRAM_PATH)})
- [Как проходит обучение](${url(react.FORMAT_PATH)})
- [Фрагмент методички](${url(react.SAMPLE_PATH)})
- [Оплата и возврат](${url(react.PAYMENT_PATH)})
- [Оферта](${url(react.OFFER_PATH)})
- [Качество обучения](${url(react.QUALITY_PATH)})`
