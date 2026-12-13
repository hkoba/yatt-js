#!/usr/bin/env -S deno test -RE

// Language specific overrides of xhf tests: FIELD[lang] and ONLY.
// Cases are ported from t/xhftest_lang.t of YATT::Lite.

import {test} from '@cross/test'
import {assertEquals, assertThrows} from '@std/assert'

import {parseAsFieldListWithLineno} from '@yatt/xhf'

import {
  emptyResults, formatSummary, loadTestItemsFromString, prepareFile, runItem,
  type TestItem
} from '../src/xhftest.ts'
import {resolveLangFields, type Lang} from '../src/xhftest_lang.ts'

const FILE = 'test.xhf'

function load(lang: Lang, src: string) {
  return loadTestItemsFromString(src, FILE, {}, lang)
}

// Resolved fields of each item.
function items(lang: Lang, src: string, ...names: string[]) {
  const [_header, ...paragraphs] = parseAsFieldListWithLineno(src, {header: true})
  return paragraphs.map(({fields}) => {
    const resolved = resolveLangFields('item', fields, lang, FILE)
    return Object.fromEntries(names.filter((n) => resolved[n] != null).map((n) => [n, resolved[n]]))
  })
}

// Items in the order of the file, with the reason if skipped.
function loadedItems(lang: Lang, src: string): [TestItem, string | undefined][] {
  const {testItems, skippedItems} = load(lang, src)
  return [
    ...testItems.map((item): [TestItem, undefined] => [item, undefined]),
    ...skippedItems.map(({item, reason}): [TestItem, string] => [item, reason]),
  ].sort(([a], [b]) => a.lineno - b.lineno)
}

function errorLike(lang: Lang, src: string, pattern: string, title: string) {
  test(title, async () => {
    assertThrows(() => load(lang, src), Error, pattern)
  })
}

const EXPECT = ['OUT', 'ERROR', 'ERROR_BODY']

{
  const src = `# header (empty)

TITLE: bool
IN: <yatt:foo x/>
OUT: 1
OUT[js]: true

IN: plain
OUT: out
ERROR[js]: ^error in js
ERROR_BODY[go][
- body in go
]

IN: all
OUT: out
ERROR: ^err
OUT[go]: out in go
`

  test('perl: subscripted fields of other languages are ignored', async () => {
    assertEquals(items('perl', src, ...EXPECT),
                 [{OUT: '1'}, {OUT: 'out'}, {OUT: 'out', ERROR: '^err'}])
  })

  test('js: OUT[js] overrides OUT, ERROR[js] replaces OUT as a group', async () => {
    assertEquals(items('js', src, ...EXPECT),
                 [{OUT: 'true'}, {ERROR: '^error in js'}, {OUT: 'out', ERROR: '^err'}])
  })

  test('go: expectations are replaced as a group', async () => {
    assertEquals(items('go', src, ...EXPECT),
                 [{OUT: '1'}, {ERROR_BODY: ['body in go']}, {OUT: 'out in go'}])
  })

  test('js: kind of test follows resolved expectation, TITLE is inherited', async () => {
    assertEquals(
      load('js', src).testItems.map(({kind, TITLE, realfile}) => ({kind, TITLE, realfile})),
      [
        {kind: 'output', TITLE: 'bool', realfile: 'f1.yatt'},
        {kind: 'error', TITLE: 'bool', realfile: 'f2.yatt'},
        {kind: 'output', TITLE: 'bool', realfile: 'f3.yatt'},
      ])
  })
}

test('header: YATT_CONFIG[lang] and YATT_RC[lang]', async () => {
  const src = `YATT_CONFIG[
- a
- 1
]
YATT_CONFIG[js][
- a
- 2
]
YATT_RC[go]: sub foo {}

IN: x
OUT: x
`
  assertEquals(
    (['perl', 'js', 'go'] as Lang[]).map((lang) => {
      const {header} = load(lang, src)
      return [header.YATT_CONFIG, header.YATT_RC]
    }),
    [[['a', '1'], undefined], [['a', '2'], undefined], [['a', '1'], 'sub foo {}']]
  )
})

{
  const src = `# header (empty)

TITLE: perl only
ONLY: perl
IN: <?perl= 1?>
OUT: 1

TITLE: js and go
ONLY:  js   go
IN: x
OUT: x

TITLE: skip and todo
SKIP[js]: not in js
TODO[go]: not yet
TODO: all
REQUIRE[perl]: No::Such::Module
PERL_MINVER[perl]: 5.010
IN: y
OUT: y
`
  const fields = ['ONLY', 'SKIP', 'TODO', 'REQUIRE', 'PERL_MINVER']

  test('perl: ONLY, SKIP, TODO, REQUIRE, PERL_MINVER', async () => {
    assertEquals(items('perl', src, ...fields), [
      {ONLY: 'perl'},
      {ONLY: 'js go'},
      {TODO: 'all', REQUIRE: ['No::Such::Module'], PERL_MINVER: '5.010'},
    ])
  })

  test('js: ONLY, SKIP[js]. File numbering is same as perl', async () => {
    assertEquals(items('js', src, ...fields), [
      {ONLY: 'perl'},
      {ONLY: 'js go'},
      {SKIP: 'not in js', TODO: 'all'},
    ])
    assertEquals(
      loadedItems('js', src).map(([item, reason]) => [item.realfile, reason]),
      [['f1.yatt', 'ONLY: perl'], ['f2.yatt', undefined], ['f3.yatt', 'SKIP: not in js']]
    )
  })

  test('go: TODO[go] overrides TODO', async () => {
    assertEquals(items('go', src, ...fields), [
      {ONLY: 'perl'},
      {ONLY: 'js go'},
      {TODO: 'not yet'},
    ])
  })
}

test('items after a skipped one inherit from it', async () => {
  const src = `# header

TITLE: perl only
ONLY: perl
IN: <?perl= 1?>
OUT: 1

OUT: 2
`
  assertEquals(
    loadedItems('js', src).map(([item, reason]) => [item.TITLE, item.realfile, reason]),
    [['perl only', 'f1.yatt', 'ONLY: perl'], ['perl only', 'f1.yatt', undefined]]
  )
})

{
  const head = "# header\n\nTITLE: t\n"

  errorLike('perl', `${head}IN: x\nOUT: x\nOUT[ruby]: y\n`,
    "Unknown language 'ruby' in XHF test field 'OUT[ruby]' at test.xhf line 6",
    "unknown language in subscript")

  errorLike('perl', `${head}IN: x\nIN[js]: y\nOUT: x\n`,
    "XHF test item field 'IN' can't have language subscript: 'IN[js]' at test.xhf line 5",
    "IN[js] is an error")

  for (const name of ['PARAM', 'FILE', 'TITLE', 'WIDGET', 'ONLY', 'YATT_CONFIG']) {
    errorLike('js', `${head}IN: x\nOUT: x\n${name}[perl]: y\n`,
      `XHF test item field '${name}' can't have language subscript: '${name}[perl]' at test.xhf line 6`,
      `${name}[perl] in item is an error (even for other language)`)
  }

  errorLike('perl', "encoding[js]: utf8\n\nIN: x\nOUT: x\n",
    "XHF test header field 'encoding' can't have language subscript: 'encoding[js]' at test.xhf line 1",
    "encoding[js] in header is an error")

  errorLike('perl', `${head}IN: x\nOUT[]: x\n`,
    "Unknown language '' in XHF test field 'OUT[]' at test.xhf line 5",
    "empty subscript")

  errorLike('perl', `${head}IN: x\nOUT[js][go]: x\n`,
    "Invalid subscript in XHF test field 'OUT[js][go]' at test.xhf line 5",
    "multiple subscripts")

  errorLike('perl', `${head}IN: x\nOUT: x\nONLY: perl javascript\n`,
    "Unknown language 'javascript' in ONLY at test.xhf line 6",
    "unknown language in ONLY")

  errorLike('perl', `${head}IN: x\nOUT: x\nONLY:\n`,
    "Empty ONLY in XHF test at test.xhf line 6",
    "empty ONLY")

  errorLike('perl', `${head}IN: x\nOUT[js]: x\nOUT:\n a\n b\nOUT[js]: y\n`,
    "Duplicate XHF test field 'OUT[js]' at test.xhf line 9",
    "duplicate subscripted field")

  errorLike('perl', `${head}IN: x\nOUT: x\nOUT: y\n`,
    "Duplicate XHF test field 'OUT' at test.xhf line 6",
    "duplicate plain field")

  errorLike('perl', `${head}IN: x\nOUT: x\n\nTITLE: a\nIN: y\n \nTITLE: b\nIN: z\n`,
    "Duplicate XHF test field 'TITLE' at test.xhf line 10",
    "broken paragraph separator is found as duplicate")

  errorLike('perl', "encoding: utf8\nencoding: utf8\n\nIN: x\nOUT: x\n",
    "Duplicate XHF test field 'encoding' at test.xhf line 2",
    "duplicate header field")

  // Not in YATT::Lite, where unknown fields are rejected by its object system.
  errorLike('js', `${head}IN: x\nOUT_JS: x\n`,
    "Unknown XHF test item field 'OUT_JS' at test.xhf line 5 (use OUT[js] instead)",
    "unknown field (OUT_JS)")
}

test('duplicate TAG and REQUIRE are multiple values (always arrays)', async () => {
  const src = `# header (empty)

TAG: entity
TAG: var
REQUIRE: A
REQUIRE[
- B
- C
]
REQUIRE[js]: X
REQUIRE[js]: Y
IN: x
OUT: x

TAG: single
IN: y
OUT: y
`
  assertEquals(items('perl', src, 'TAG', 'REQUIRE'),
               [{TAG: ['entity', 'var'], REQUIRE: ['A', 'B', 'C']}, {TAG: ['single']}])
  assertEquals(items('js', src, 'TAG', 'REQUIRE'),
               [{TAG: ['entity', 'var'], REQUIRE: ['X', 'Y']}, {TAG: ['single']}])
})

test('TODO items do not fail, and are counted apart in the summary', async () => {
  const fixture = new URL('./xhftest_report/todo.xhf', import.meta.url).pathname
  const results = emptyResults()
  const {testItems, ctx} = prepareFile(fixture, {ext_public: ['.yatt']}, results)

  assertEquals(testItems.map((item) => item.TITLE),
               ['todo, fails', 'todo, passes', 'after skipped'])
  for (const item of testItems) {
    await runItem(item, ctx)
  }

  assertEquals(formatSummary(results).split('\n'), [
    'spec coverage: 40.0% (2 passed / 5 items): 0 nimpl, 0 other failures, 1 todo, 2 skipped',
    'TODO:',
    '   1  No such widget yatt:nosuch for token element',
    '      todo.xhf:3',
    'TODO passed (remove the TODO):',
    '      todo.xhf:10',
    // 一覧が画面より長くなるので、最後にも出す。
    'spec coverage: 40.0% (2 passed / 5 items): 0 nimpl, 0 other failures, 1 todo, 2 skipped',
  ])
})
