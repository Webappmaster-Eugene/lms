import * as node from '../data/bootcamp'
import * as react from '../data/react-next-bootcamp'

const WORKLOAD_UPDATED = '2026-12-20'

// Даты редакций для sitemap и JSON-LD. Пересборка без правок текста их не меняет.
export const PUBLIC_PAGES = new Map([
  ['/', '2026-12-20'],
  ['/bootcamp/', '2026-12-17'],
  [node.BOOTCAMP_PATH, WORKLOAD_UPDATED],
  [node.PROGRAM_PATH, WORKLOAD_UPDATED],
  [node.FORMAT_PATH, WORKLOAD_UPDATED],
  [node.PAYMENT_PATH, node.PAGE_UPDATED.iso],
  [node.OFFER_PATH, node.PAGE_UPDATED.iso],
  [node.QUALITY_PATH, node.PAGE_UPDATED.iso],
  [react.BOOTCAMP_PATH, react.PAGE_UPDATED.iso],
  [react.PROGRAM_PATH, WORKLOAD_UPDATED],
  [react.FORMAT_PATH, WORKLOAD_UPDATED],
  [react.PAYMENT_PATH, react.PAGE_UPDATED.iso],
  [react.OFFER_PATH, react.PAGE_UPDATED.iso],
  [react.QUALITY_PATH, react.PAGE_UPDATED.iso],
  [react.SAMPLE_PATH, react.PAGE_UPDATED.iso],
  [node.PRIVACY_PATH, node.CONSENT_VERSION],
  [node.CONSENT_PATH, node.CONSENT_VERSION],
])
