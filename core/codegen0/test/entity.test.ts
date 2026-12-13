#!/usr/bin/env -S deno test -RE

// entity 関数: 組み込みのもの (src/yatt/entities.ts) と、呼び出しの形。

import {test} from '@cross/test'
import {assertEquals} from '@std/assert'

import {emptyResults, prepareFile, runItem, specConfig} from '../src/xhftest.ts'
import {entities} from '../src/yatt.ts'
import {builtinEntFns, entFnJsName} from '../src/declaration/index.ts'

const __dirname = new URL('.', import.meta.url).pathname

test('entity functions in templates', async () => {
  const results = emptyResults()
  const {testItems, ctx} = prepareFile(
    `${__dirname}entity/entity.xhf`, specConfig(), results
  )
  for (const item of testItems) {
    await runItem(item, ctx)
  }
  assertEquals(
    results.failures.map(({item, message}) => `${item.TITLE}: ${message}`), []
  )
  assertEquals(results.passed, testItems.length)
})

test('the table of builtin entities matches the module', () => {
  assertEquals(
    Object.keys(builtinEntFns).map(entFnJsName).sort(),
    Object.keys(entities).sort()
  )
})

test('format', () => {
  const {format} = entities
  assertEquals(format('foo%2$sbar%1$sbaz', 'X', 'Y'), 'fooYbarXbaz')
  assertEquals(format('%s-%s', 'a', 'b'), 'a-b')
  assertEquals(format('%05d|%-5d|%5d|%+d', 42, 42, 42, 42), '00042|42   |   42|+42')
  assertEquals(format('%.2f %5.1f %x %X %o %b', 3.14159, 2.25, 255, 255, 8, 5), '3.14   2.3 ff FF 10 101')
  assertEquals(format('%-6s|%6s|%.2s', 'ab', 'ab', 'abcdef'), 'ab    |    ab|ab')
  assertEquals(format('100%% %s', undefined), '100% ')
  assertEquals(format('%c%c', 89, 0x3042), 'Yあ')
})

test('url_encode', () => {
  const {url_encode} = entities
  assertEquals(
    url_encode('http://0:5000/foo?x=y&z=w;p=q'),
    'http://0:5000/foo%3Fx%3Dy%26z%3Dw%3Bp%3Dq'
  )
  assertEquals(url_encode('a b', undefined, 'あ'), 'a+b%E3%81%82')
})

test('join, concat, default, alternative, val', () => {
  const {join, concat, default_, alternative, val} = entities
  assertEquals(join('-', 'A', 'B', '', undefined, 'C', 0), 'A-B-C-0')
  assertEquals(concat('A', undefined, 1), 'A1')
  assertEquals(default_(undefined, '', 0, 'x'), 0)
  assertEquals(default_(undefined, ''), '')
  assertEquals(alternative('ja', ['en', 'ja']), 'en')
  assertEquals(alternative('en', ['en', 'ja']), 'ja')
  assertEquals(alternative(undefined, [undefined, 'ja']), 'ja')
  assertEquals(val(), undefined)
})
