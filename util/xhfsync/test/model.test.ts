#!/usr/bin/env -S deno test -RE

import {test} from '@cross/test'
import {assertEquals, assertThrows} from '@std/assert'

import {
  stripProgress, mergeUpstream, annotate, itemsWithTodo, parseUpstream, updateUpstream
} from '../src/model.ts'

const BASE = `# header comment
encoding: utf8

TITLE: one
IN:
 <h2>one</h2>
OUT:
 <h2>one</h2>

TITLE: two
IN:
 <yatt:two/>
OUT:
 2


FILE: three.yatt
IN:
 three

TITLE: four
IN:
 4
ERROR: ^four
`

// BASE plus progress fields.
const LOCAL = BASE
  .replace('TITLE: two\n', 'TITLE: two\nTODO[js]: two is not yet\n')
  .replace('FILE: three.yatt\n', 'SKIP[js]: three\nFILE: three.yatt\n')
  .replace('ERROR: ^four\n', 'ERROR: ^four\nTODO[js]: at the end\n')

test('stripProgress: gives the base', async () => {
  assertEquals(stripProgress(LOCAL, 'js'), BASE)
})

test('stripProgress: fields of other languages and plain ones stay', async () => {
  const src = 'TITLE: x\nTODO: all\nTODO[perl]: perl\nSKIP[go]: go\nIN: x\n'
  assertEquals(stripProgress(src, 'js'), src)
  assertEquals(stripProgress(src, 'perl'), 'TITLE: x\nTODO: all\nSKIP[go]: go\nIN: x\n')
})

test('stripProgress: fields of many lines', async () => {
  assertEquals(
    stripProgress('TITLE: x\nTODO[js]:\n line 1\n line 2\nIN: x\n', 'js'),
    'TITLE: x\nIN: x\n')
})

test('stripProgress: an item of progress fields only is an error', async () => {
  assertThrows(() => stripProgress('TITLE: x\n\nTODO[js]: y\n', 'js'),
    Error, 'An item has TODO[js]/SKIP[js] only: line 3')
})

test('mergeUpstream: same upstream changes nothing', async () => {
  const {text, report} = mergeUpstream(LOCAL, BASE, BASE, 'js')
  assertEquals(text, LOCAL)
  assertEquals(report, {kept: 3, changed: [], dropped: []})
})

test('mergeUpstream: items added, and changes next to the progress fields', async () => {
  const upstream = BASE
    .replace('TITLE: one\n', 'TITLE: zero\nIN: 0\nOUT: 0\n\nTITLE: one\n')
    // git merge-file takes these as conflicts.
    .replace('TITLE: two\nIN:\n <yatt:two/>\n', 'TITLE: two\nONLY: perl js\nIN:\n <yatt:two />\n')
    .replace('ERROR: ^four\n', 'ERROR: ^four$\n')
  const {text, report} = mergeUpstream(LOCAL, BASE, upstream, 'js')

  assertEquals(text, upstream
    .replace('TITLE: two\n', 'TITLE: two\nTODO[js]: two is not yet\n')
    .replace('FILE: three.yatt\n', 'SKIP[js]: three\nFILE: three.yatt\n')
    .replace('TITLE: four\n', 'TITLE: four\nTODO[js]: at the end\n'))
  assertEquals(stripProgress(text, 'js'), upstream)
  assertEquals(report, {
    kept: 1,
    changed: ['line 14 "two"', 'line 26 "four"'],
    dropped: []
  })
})

test('mergeUpstream: items removed and moved', async () => {
  const upstream = `encoding: utf8

TITLE: four
IN:
 4
ERROR: ^four

TITLE: one
IN:
 <h2>one</h2>
OUT:
 <h2>one</h2>

FILE: three.yatt
IN:
 three
`
  const {text, report} = mergeUpstream(LOCAL, BASE, upstream, 'js')
  assertEquals(stripProgress(text, 'js'), upstream)
  assertEquals(text, upstream
    .replace('FILE: three.yatt\n', 'SKIP[js]: three\nFILE: three.yatt\n'))
  assertEquals(report, {
    kept: 1,
    changed: [],
    dropped: [
      {item: 'line 10 "two"', progress: ['TODO[js]: two is not yet']},
      {item: 'line 23 "four"', progress: ['TODO[js]: at the end']}
    ]
  })
})

test('mergeUpstream: a renamed item keeps its progress fields when it is alone', async () => {
  const upstream = BASE.replace('TITLE: two\n', 'TITLE: two (renamed)\n')
  const {text, report} = mergeUpstream(LOCAL, BASE, upstream, 'js')
  assertEquals(text, LOCAL.replace('TITLE: two\n', 'TITLE: two (renamed)\n'))
  assertEquals(report.changed, ['line 10 "two (renamed)"'])
})

test('mergeUpstream: local changes other than progress fields are refused', async () => {
  assertThrows(
    () => mergeUpstream(LOCAL.replace('<h2>one</h2>', '<h3>one</h3>'), BASE, BASE, 'js'),
    Error, 'differs from its base in more than TODO[js]/SKIP[js]')
})

test('annotate: adds TODO after TITLE, or before the first field', async () => {
  const text = annotate(BASE, {
    add: new Map([[4, 'reason one'], [17, 'reason three\nsecond line'], [21, '']]),
    remove: new Set()
  }, 'js')
  assertEquals(text, BASE
    .replace('TITLE: one\n', 'TITLE: one\nTODO[js]: reason one\n')
    .replace('FILE: three.yatt\n', 'TODO[js]: reason three\nFILE: three.yatt\n')
    .replace('TITLE: four\n', 'TITLE: four\nTODO[js]:\n'))
})

test('annotate: keeps TODO which is there, and removes on request', async () => {
  const text = annotate(LOCAL, {
    add: new Map([[10, 'another reason']]),
    remove: new Set([23])
  }, 'js')
  assertEquals(text, LOCAL.replace('TODO[js]: at the end\n', ''))
})

test('annotate: the last line without newline', async () => {
  assertEquals(
    annotate('TITLE: x', {add: new Map([[1, 'why']]), remove: new Set()}, 'js'),
    'TITLE: x\nTODO[js]: why\n')
})

const UPSTREAM = `# comment

1-basic.xhf aaa bbb
`

test('parseUpstream / updateUpstream', async () => {
  assertEquals(parseUpstream(UPSTREAM), [{file: '1-basic.xhf', commit: 'aaa', blob: 'bbb'}])
  assertEquals(
    updateUpstream(UPSTREAM, {file: '1-basic.xhf', commit: 'ccc', blob: 'ddd'}),
    '# comment\n\n1-basic.xhf ccc ddd\n')
  assertEquals(
    updateUpstream(UPSTREAM, {file: '3-my.xhf', commit: 'ccc', blob: 'ddd'}),
    UPSTREAM + '3-my.xhf ccc ddd\n')
  assertThrows(() => parseUpstream('1-basic.xhf aaa\n'), Error, 'Invalid line in UPSTREAM')
})

test('itemsWithTodo', async () => {
  assertEquals([...itemsWithTodo(LOCAL, 'js')], [10, 23])
  assertEquals([...itemsWithTodo(LOCAL, 'perl')], [])
})
