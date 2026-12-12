#!/usr/bin/env -S deno run -RE -W --allow-run=git

// Keeps test/spec_xhf/*.xhf in sync with t/xhf/lite/*.xhf of YATT::Lite.
// See "YATT::Lite との同期" in docs/dev/runnable-modules.md.

import * as path from 'node:path'
import * as process from 'node:process'

import {runCli, type TestOutcome} from '@yatt/xhfsync'

import {
  prepareFile, runItem, emptyResults, specConfig, failureCause,
  type Failure, type TestItem
} from './xhftest.ts'

async function runTests(fn: string): Promise<TestOutcome> {
  const results = emptyResults()
  const {testItems, skippedItems, ctx} = prepareFile(fn, specConfig(), results)

  // Reports of the failures are of no use here.
  const {warn} = console
  console.warn = () => {}
  try {
    for (const item of testItems) {
      try {
        await runItem(item, ctx)
      } catch {
        // It is in results.failures.
      }
    }
  } finally {
    console.warn = warn
  }

  const ref = (item: TestItem) => ({lineno: item.lineno, title: item.TITLE})
  return {
    passed: results.passed,
    todo: results.todo.length,
    skipped: results.skipped,
    failures: results.failures.map(failure => ({...ref(failure.item), reason: todoReason(failure)})),
    todoPassed: results.todoPassed.map(ref),
    outOfScope: skippedItems
      .filter(({reason}) => reason.startsWith('ONLY:'))
      .map(({item, reason}) => ({...ref(item), reason}))
  }
}

// One line to start with. A person is expected to rewrite it.
function todoReason(failure: Failure): string {
  if (failure.nimpl) {
    return `${failure.nimpl.split(' ')[0]} が NIMPL`
  }
  const message = failure.message.replace(/^follow-on failure: caused by \S+ /, '')
  const wrongError = message.match(/^Expected actual: "(.*)/)
  let cause
  if (wrongError) {
    cause = `エラーが違う: ${failureCause(wrongError[1]).replace(/" to match: .*/, '')}`
  } else if (message.startsWith('Values are not equal.')) {
    cause = '出力が違う'
  } else if (message.startsWith('Failed assertion: Failed to detect error')) {
    cause = 'エラーにならない'
  } else {
    cause = failureCause(message)
  }
  cause = cause.replace(/ at data:\S+/, '')
  return cause.length > 100 ? cause.slice(0, 100) + '…' : cause
}

if (import.meta.main) {
  process.exit(await runCli({
    command: 'spec_xhf_sync.ts',
    dir: path.join(import.meta.dirname!, '../test/spec_xhf'),
    lang: 'js',
    upstreamName: 'YATT::Lite',
    upstreamDir: 't/xhf/lite',
    upstreamEnv: 'YATT_LITE_DIR',
    runTests
  }, process.argv.slice(2)))
}
