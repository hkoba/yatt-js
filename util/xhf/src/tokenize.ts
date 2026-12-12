#!/usr/bin/env -S deno run -RE

import {paragraph} from './paragraph.ts'

import type {XHF_Options} from './options.ts'

import {count_newlines} from '@yatt/lrxml'

export type Sigil = ':' | '-' | ',' | '=' | '[' | ']' | '{' | '}'

export type XHF_Token = {
  lineno: number
  name: string | null
  sigil: Sigil
  value: string
}

const cc_name   =    "[0-9A-Za-z_\\.\\-/~!]";
const re_suffix = "\\[[0-9A-Za-z_\\.\\-/~!]*\\]";
const cc_sigil  = "[:\\#,\\-=\\[\\]\\{\\}]";
const cc_tabsp  = "[\\ \\t]";

export const re_item: RegExp = new RegExp(
  `^(?<name>${cc_name}*(?:${re_suffix})*)`
    + `(?<sigil>${cc_sigil})`
    + `(?:(?<tabsp>${cc_tabsp})|(?<eol>\n|$))`
)

const CLO: {[k: string]: string}       = {']': '[',  '}': '{'}
const NAMELESS: {[k: string]: boolean} = {']': true, '}': true, '-': true}

export type Match = {name: string, sigil: Sigil | '#', tabsp?: string, eol?: string}

/** Splits a paragraph into chunks, each of which starts at the beginning of a line. */
export function splitChunks(para: string): string[] {
  return para.split(/(?<=\n)(?=[^\ \t])/)
}

export function* tokenizer(str: string, options?: XHF_Options): Generator<XHF_Token[]> {
  let lineno = 1
  let paraNo = 0;
  for (const para of paragraph(str)) {
    ++paraNo;
    const tokens: XHF_Token[] = []
    for (const item of splitChunks(para[0])) {
      // console.log(lineno, item)
      if (item === "" || /^\#/.test(item)) {
        lineno += count_newlines(item); continue
      }
      const match = item.match(re_item)
      if (! match)
        throw new Error(`Invalid XHF token ((${item}))`)
      const mg = match.groups as Match

      if (mg.name === '') {
        if (mg.sigil === ':')
          throw new Error(`Invalid XHF token(name is empty for ${match})`)
      }
      else if (NAMELESS[mg.sigil]) {
        throw new Error(`Invalid XHF token('${mg.sigil}' should not be prefixed by name ${mg.name})`)
      }

      if (mg.sigil === '#') {
        lineno += count_newlines(item); continue
      }

      const name = CLO[mg.sigil] ? null : mg.name

      let value = item.
        substring(match[0].length).
        replaceAll(/\n[\ \t]/g, '\n')

      if (mg.eol) {
        // verbatim mode
        value = value.replace(/^[\ \t]/, '')
      } else {
        value = value.trim()
      }

      tokens.push({lineno, name, sigil: mg.sigil, value})

      lineno += count_newlines(item)
    }

    if (tokens.length
      || paraNo == 1 && options?.header
      || (options?.keep_empty_items ?? false)) {
      yield tokens
    }
    lineno += para[1]
  }
}

if (import.meta.main) {
  (async () => {
    const process = await import("node:process")
    const fs = await import('node:fs')

    // console.log(re_item)

    for (const fileName of process.argv.slice(2)) {
      const str = fs.readFileSync(fileName, {encoding: 'utf-8'})
      for (const item of tokenizer(str)) {
        console.dir(item, {colors: true, depth: null})
      }
    }
  })()
}
