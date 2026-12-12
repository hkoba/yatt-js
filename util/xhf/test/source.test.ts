#!/usr/bin/env -S deno test -RE

import {test} from "@cross/test"
import {assertEquals, assertThrows} from '@std/assert'

import {readFileSync, globSync} from 'node:fs'
import * as process from "node:process"

import {splitItems, joinItems, itemText} from '../src/source.ts'
import {parseAsFieldListWithLineno} from '../src/parse.ts'

const SRC = `# -*- coding: utf-8 -*-
encoding: utf8

# comment only

TITLE: foo
# about PARAM
PARAM[
- a
# nested comment
- b
]
IN:
 <h2>x</h2>
 
 y
OUT[js]: z


TODO[js]: not yet
FILE: bar.yatt
`

test('splitItems keeps the source', async () => {
  assertEquals(joinItems(splitItems(SRC)), SRC)
})

test('splitItems: items, chunks and line numbers', async () => {
  const brief = splitItems(SRC).map(item => ({
    lineno: item.lineno,
    sep: item.sep,
    chunks: item.chunks.map(chunk =>
      [chunk.lineno, chunk.kind === 'field' ? chunk.name : '#', chunk.text])
  }))
  assertEquals(brief, [
    {lineno: 2, sep: '\n', chunks: [
      [1, '#', '# -*- coding: utf-8 -*-\n'],
      [2, 'encoding', 'encoding: utf8\n']
    ]},
    {lineno: 4, sep: '\n', chunks: [
      [4, '#', '# comment only\n']
    ]},
    {lineno: 6, sep: '\n\n', chunks: [
      [6, 'TITLE', 'TITLE: foo\n'],
      [7, '#', '# about PARAM\n'],
      [8, 'PARAM', 'PARAM[\n- a\n# nested comment\n- b\n]\n'],
      [13, 'IN', 'IN:\n <h2>x</h2>\n \n y\n'],
      [17, 'OUT[js]', 'OUT[js]: z\n']
    ]},
    {lineno: 20, sep: '', chunks: [
      [20, 'TODO[js]', 'TODO[js]: not yet\n'],
      [21, 'FILE', 'FILE: bar.yatt\n']
    ]}
  ])
})

test('splitItems: itemText is the item without the separator', async () => {
  assertEquals(itemText(splitItems('a: 1\nb: 2\n\n\nc: 3\n')[0]), 'a: 1\nb: 2\n')
})

test('splitItems: source without the last newline', async () => {
  const src = 'a: 1\n\nb: 2'
  assertEquals(joinItems(splitItems(src)), src)
})

test('splitItems: nameless fields', async () => {
  assertEquals(
    splitItems('- a\n- b\n{\nx: 1\n}\n')[0].chunks.map(chunk => chunk.text),
    ['- a\n', '- b\n', '{\nx: 1\n}\n']
  )
})

test('splitItems: close without open is an error', async () => {
  assertThrows(() => splitItems('a: 1\n]\n'), Error, "Field close ']' without open at line 2")
})

test('splitItems: invalid token is an error', async () => {
  assertThrows(() => splitItems('a b c\n'), Error, 'Invalid XHF token')
})

// Real files: no loss, and same fields at same lines as the parser.
const __dirname = new URL('.', import.meta.url).pathname
const files = globSync(`${__dirname}/../../../core/codegen0/test/spec_xhf/*.xhf`)
for (const dir of (process.env.XHF_TEST_DIRS ?? '').split(':').filter(dir => dir !== '')) {
  files.push(...globSync(`${dir}/*.xhf`))
}

for (const fn of files) {
  test(`splitItems agrees with the parser: ${fn.replace(/.*\/(?=[^\/]+\/[^\/]+$)/, '')}`, async () => {
    const src = readFileSync(fn, {encoding: 'utf-8'})
    const items = splitItems(src)
    assertEquals(joinItems(items), src)

    const fields = (item: {chunks: ReturnType<typeof splitItems>[number]['chunks']}) =>
      item.chunks.flatMap(chunk => chunk.kind === 'field' ? [[chunk.lineno, chunk.name]] : [])
    assertEquals(
      items.filter(item => fields(item).length).map(item => ({lineno: item.lineno, fields: fields(item)})),
      [...parseAsFieldListWithLineno(src)].map(item => ({
        lineno: item.lineno, fields: item.fields.map(field => [field.lineno, field.name])
      }))
    )
  })
}
