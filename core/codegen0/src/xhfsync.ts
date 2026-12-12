#!/usr/bin/env -S deno run -RE -W --allow-run=git

// Keeps test/spec_xhf/*.xhf in sync with t/xhf/lite/*.xhf of YATT::Lite.
// See "YATT::Lite との同期" in docs/dev/runnable-modules.md.

import {readFileSync, writeFileSync, existsSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import * as path from 'node:path'
import * as process from 'node:process'

import {
  stripProgress, mergeUpstream, annotate, parseUpstream, updateUpstream,
  type Annotation, type UpstreamEntry
} from './xhfsync/model.ts'
import {
  prepareFile, runItem, emptyResults, specConfig, failureCause, type Failure
} from './xhftest.ts'
import type {Lang} from './xhftest_lang.ts'

const LANG: Lang = 'js'
const UPSTREAM_DIR = 't/xhf/lite'

const USAGE = `Usage: xhfsync.ts [--yatt=DIR] [--dir=DIR] COMMAND ARGS...

  status [--ref=REF] [FILE...]  Check the files against their base in UPSTREAM.
                                With --ref, tell whether REF has a newer one.
  import REF FILE               Take a new file from REF of YATT::Lite.
  merge REF [FILE...]           Take the changes of REF, keeping TODO[js]/SKIP[js].
  annotate [--fix] FILE...      Run the tests and add TODO[js] to failing items.
                                With --fix, remove TODO[js] of passing items too.

  --yatt=DIR  The clone of YATT::Lite (default: $YATT_LITE_DIR).
  --dir=DIR   Where the xhf files and UPSTREAM are (default: test/spec_xhf).
`

class UsageError extends Error {}

type Env = {
  dir: string
  yatt?: string
}

function git(env: Env, args: string[], input?: string): string {
  if (! env.yatt) {
    throw new UsageError('Where is the clone of YATT::Lite? Give --yatt=DIR or $YATT_LITE_DIR.')
  }
  return execFileSync('git', ['-C', env.yatt, ...args], {
    input, encoding: 'utf-8', maxBuffer: 64 * 1024 * 1024,
    stdio: ['pipe', 'pipe', 'inherit']
  })
}

function blobOf(content: string): string {
  // The hash does not depend on the repository.
  return execFileSync('git', ['hash-object', '--stdin'], {input: content, encoding: 'utf-8'}).trim()
}

function upstreamPath(env: Env): string {
  return path.join(env.dir, 'UPSTREAM')
}

function readUpstream(env: Env): string {
  return existsSync(upstreamPath(env)) ? readFileSync(upstreamPath(env), 'utf-8') : ''
}

function entriesFor(env: Env, files: string[]): UpstreamEntry[] {
  const entries = parseUpstream(readUpstream(env))
  if (! files.length) {
    return entries
  }
  return files.map(file => {
    const entry = entries.find(entry => entry.file === path.basename(file))
    if (! entry) {
      throw new UsageError(`${path.basename(file)} is not in UPSTREAM. Use 'import' for a new file.`)
    }
    return entry
  })
}

function readLocal(env: Env, file: string): string {
  return readFileSync(path.join(env.dir, file), 'utf-8')
}

function refBlob(env: Env, ref: string, file: string): string {
  return git(env, ['rev-parse', '--verify', `${ref}:${UPSTREAM_DIR}/${file}`]).trim()
}

function refCommit(env: Env, ref: string): string {
  return git(env, ['rev-parse', '--verify', `${ref}^{commit}`]).trim()
}

function status(env: Env, files: string[], ref?: string): boolean {
  let ok = true
  for (const {file, blob} of entriesFor(env, files)) {
    const notes = []
    if (blobOf(stripProgress(readLocal(env, file), LANG)) !== blob) {
      ok = false
      notes.push('DIFFERS from its base in more than TODO[js]/SKIP[js]')
    } else {
      notes.push('same as its base')
    }
    if (ref != null) {
      notes.push(refBlob(env, ref, file) === blob
        ? `up to date with ${ref}` : `${ref} has changes`)
    }
    console.log(`${file}: ${notes.join(', ')}`)
  }
  return ok
}

function importFile(env: Env, ref: string, fileArg: string): void {
  const file = path.basename(fileArg)
  const dest = path.join(env.dir, file)
  if (existsSync(dest) || parseUpstream(readUpstream(env)).some(entry => entry.file === file)) {
    throw new UsageError(`${file} is here already. Use 'merge' to update it.`)
  }
  const blob = refBlob(env, ref, file)
  writeFileSync(dest, git(env, ['cat-file', 'blob', blob]))
  writeFileSync(upstreamPath(env),
    updateUpstream(readUpstream(env), {file, commit: refCommit(env, ref), blob}))
  console.log(`${file}: imported. Run 'annotate ${file}' next.`)
}

function merge(env: Env, ref: string, files: string[]): void {
  const commit = refCommit(env, ref)
  for (const {file, blob: baseBlob} of entriesFor(env, files)) {
    const blob = refBlob(env, ref, file)
    if (blob === baseBlob) {
      console.log(`${file}: up to date`)
      continue
    }
    const {text, report} = mergeUpstream(
      readLocal(env, file),
      git(env, ['cat-file', 'blob', baseBlob]),
      git(env, ['cat-file', 'blob', blob]),
      LANG
    )
    writeFileSync(path.join(env.dir, file), text)
    writeFileSync(upstreamPath(env), updateUpstream(readUpstream(env), {file, commit, blob}))

    console.log(`${file}: merged. TODO[js]/SKIP[js] kept in ${report.kept} items.`)
    if (report.changed.length) {
      console.log(`  Changed in upstream (check their TODO[js]/SKIP[js]):`)
      report.changed.forEach(item => console.log(`    ${item}`))
    }
    if (report.dropped.length) {
      console.log(`  Gone from upstream (their TODO[js]/SKIP[js] are dropped):`)
      report.dropped.forEach(({item, progress}) =>
        console.log(`    ${item}: ${progress.join(' / ')}`))
    }
    console.log(`  Run 'annotate ${file}' next.`)
  }
}

async function annotateFile(env: Env, fileArg: string, fix: boolean): Promise<void> {
  const fn = existsSync(fileArg) ? fileArg : path.join(env.dir, fileArg)
  const results = emptyResults()
  const {testItems, ctx} = prepareFile(fn, specConfig(), results)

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

  const note: Annotation = {
    add: new Map(results.failures.map(failure => [failure.item.lineno, todoReason(failure)])),
    remove: new Set(fix ? results.todoPassed.map(item => item.lineno) : [])
  }
  if (note.add.size || note.remove.size) {
    writeFileSync(fn, annotate(readFileSync(fn, 'utf-8'), note, LANG))
  }

  const file = path.basename(fn)
  console.log(`${file}: ${results.passed} passed, ${results.todo.length} todo,`
    + ` ${results.skipped} skipped, TODO[js] added to ${note.add.size} items.`)
  for (const failure of results.failures) {
    console.log(`  + ${failure.item.lineno}: ${failure.item.TITLE}: ${todoReason(failure)}`)
  }
  if (results.todoPassed.length) {
    console.log(fix ? `  TODO[js] removed from passing items:`
      : `  Passing items with TODO[js] (--fix removes it):`)
    for (const item of results.todoPassed) {
      console.log(`  - ${item.lineno}: ${item.TITLE}`)
    }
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

async function main(argv: string[]): Promise<number> {
  const env: Env = {
    dir: path.join(import.meta.dirname!, '../test/spec_xhf'),
    yatt: process.env.YATT_LITE_DIR
  }
  const opts: {[k: string]: string} = {}
  const args = []
  for (const arg of argv) {
    const match = arg.match(/^--(\w+)(?:=(.*))?$/)
    if (match) {
      opts[match[1]] = match[2] ?? ''
    } else {
      args.push(arg)
    }
  }
  if (opts.yatt != null) env.yatt = opts.yatt
  if (opts.dir != null) env.dir = opts.dir
  const unknown = Object.keys(opts).filter(name => ! ['yatt', 'dir', 'ref', 'fix'].includes(name))

  const [command, ...rest] = args
  try {
    if (unknown.length) {
      throw new UsageError(`Unknown option: --${unknown[0]}`)
    }
    switch (command) {
      case 'status':
        return status(env, rest, opts.ref) ? 0 : 1
      case 'import':
        if (rest.length !== 2) throw new UsageError('import needs REF and FILE.')
        importFile(env, rest[0], rest[1])
        return 0
      case 'merge':
        if (rest.length < 1) throw new UsageError('merge needs REF.')
        merge(env, rest[0], rest.slice(1))
        return 0
      case 'annotate':
        if (rest.length < 1) throw new UsageError('annotate needs FILE.')
        for (const file of rest) {
          await annotateFile(env, file, opts.fix != null)
        }
        return 0
      default:
        throw new UsageError(command ? `Unknown command: ${command}` : 'No command.')
    }
  } catch (error) {
    if (error instanceof UsageError) {
      console.error(`${error.message}\n\n${USAGE}`)
      return 2
    }
    console.error(error instanceof Error ? error.message : error)
    return 1
  }
}

if (import.meta.main) {
  process.exit(await main(process.argv.slice(2)))
}
