#!/usr/bin/env -S deno run -RE

import {paragraph} from './paragraph.ts'
import {re_item, splitChunks, type Match} from './tokenize.ts'

import {count_newlines} from '@yatt/lrxml'

/**
 * A part of an item as written in the source.
 * `text` of a field has all of its lines, including the nested ones.
 */
export type XHF_SourceChunk = {
  kind: 'field'
  // '' for a nameless one like `- value`.
  name: string
  lineno: number
  text: string
} | {
  kind: 'comment'
  lineno: number
  text: string
}

export type XHF_SourceItem = {
  // Where its first field starts, like the parser reports.
  lineno: number
  chunks: XHF_SourceChunk[]
  // Empty lines which follow.
  sep: string
}

const OPEN: {[k: string]: boolean}  = {'[': true, '{': true}
const CLOSE: {[k: string]: boolean} = {']': true, '}': true}

/**
 * Splits the source into items without loss: joinItems() of the result is
 * the same string. This is for tools which edit xhf files by fields.
 * An item may have comments only.
 */
export function splitItems(str: string): XHF_SourceItem[] {
  const items: XHF_SourceItem[] = []
  let lineno = 1
  for (const [para, nSep] of paragraph(str)) {
    const chunks: XHF_SourceChunk[] = []
    let depth = 0
    for (const text of splitChunks(para)) {
      if (text === '') continue
      const sigil = sigilOf(text)
      const last = chunks[chunks.length - 1]
      if (depth > 0 && last) {
        last.text += text
      } else if (sigil.sigil === '#') {
        chunks.push({kind: 'comment', lineno, text})
      } else {
        chunks.push({kind: 'field', name: sigil.name, lineno, text})
      }
      if (OPEN[sigil.sigil]) {
        depth++
      } else if (CLOSE[sigil.sigil]) {
        depth--
        if (depth < 0)
          throw new Error(`Invalid XHF: Field close '${sigil.sigil}' without open at line ${lineno}`)
      }
      lineno += count_newlines(text)
    }
    const first = chunks.find(chunk => chunk.kind === 'field') ?? chunks[0]
    items.push({
      lineno: first ? first.lineno : lineno,
      chunks,
      sep: '\n'.repeat(nSep)
    })
    lineno += nSep
  }
  return items
}

function sigilOf(text: string): {name: string, sigil: Match['sigil']} {
  if (/^\#/.test(text)) {
    return {name: '', sigil: '#'}
  }
  const match = text.match(re_item)
  if (! match)
    throw new Error(`Invalid XHF token ((${text}))`)
  const {name, sigil} = match.groups as Match
  return {name, sigil}
}

export function joinItems(items: XHF_SourceItem[]): string {
  return items.map(item => itemText(item) + item.sep).join('')
}

/** The source of the item without the empty lines which follow. */
export function itemText(item: XHF_SourceItem): string {
  return item.chunks.map(chunk => chunk.text).join('')
}

if (import.meta.main) {
  (async () => {
    const process = await import("node:process")
    const fs = await import('node:fs')

    for (const fileName of process.argv.slice(2)) {
      const str = fs.readFileSync(fileName, {encoding: 'utf-8'})
      for (const item of splitItems(str)) {
        console.dir(item, {colors: true, depth: null})
      }
    }
  })()
}
