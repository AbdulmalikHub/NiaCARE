'use client'

import { btn } from './ui'

export function PrintButton() {
  return (
    <button type="button" className={btn.primary} onClick={() => window.print()}>
      Print / save as PDF
    </button>
  )
}
