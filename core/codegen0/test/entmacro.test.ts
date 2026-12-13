#!/usr/bin/env -S deno test -RE

// entmacro: `&yatt:NAME(...);` をコンパイル時に式へ展開する仕組み。

import {test} from '@cross/test'
import {assertEquals} from '@std/assert'

import {emptyResults, prepareFile, runItem, specConfig} from '../src/xhftest.ts'

const __dirname = new URL('.', import.meta.url).pathname

test('entmacro defined', async () => {
  const results = emptyResults()
  const {testItems, ctx} = prepareFile(
    `${__dirname}entmacro/defined.xhf`, specConfig(), results
  )
  assertEquals(testItems.length, 5)
  for (const item of testItems) {
    await runItem(item, ctx)
  }
  assertEquals(results.failures, [])
  assertEquals(results.passed, 5)
})
