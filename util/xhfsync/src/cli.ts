// The subcommands of xhfsync. This has no command of its own, because
// `annotate` needs a test runner. A package which has xhf tests gives it,
// and has the command (see core/codegen0/src/spec_xhf_sync.ts).

import {readFileSync, writeFileSync, existsSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import * as path from 'node:path'
import * as process from 'node:process'

import {
  stripProgress, mergeUpstream, annotate, itemsWithTodo, progressNames,
  parseUpstream, updateUpstream,
  type Annotation, type UpstreamEntry, type Lang
} from './model.ts'

/** An item of an xhf file, told by the line number where its first field starts. */
export type ItemRef = {lineno: number, title: string}

/** What happened when the tests of one xhf file ran. */
export type TestOutcome = {
  passed: number
  // Items which fail as their TODO says.
  todo: number
  skipped: number
  // Items which fail without TODO, with one line of reason for each.
  failures: (ItemRef & {reason: string})[]
  // Items which pass with TODO.
  todoPassed: ItemRef[]
  // Items which are never run in this language (ONLY), with why.
  outOfScope: (ItemRef & {reason: string})[]
}

export type SyncConfig = {
  // Name of the command, for the usage.
  command: string
  // Where the copies of the xhf files and UPSTREAM are.
  dir: string
  // The language of the copies. Progress fields are TODO[lang] and SKIP[lang].
  lang: Lang
  // What the upstream is called, for messages.
  upstreamName: string
  // The directory of the xhf files in the upstream repository.
  upstreamDir: string
  // The environment variable which tells where the clone of the upstream is.
  upstreamEnv: string
  runTests: (file: string) => Promise<TestOutcome>
}

class UsageError extends Error {}

type Env = SyncConfig & {
  upstream?: string
}

function usage(env: Env): string {
  const progress = progressNames(env.lang).join('/')
  const todo = `TODO[${env.lang}]`
  return `Usage: ${env.command} [--upstream=DIR] [--dir=DIR] COMMAND ARGS...

  status [--ref=REF] [FILE...]  Check the files against their base in UPSTREAM.
                                With --ref, tell whether REF has a newer one.
  import REF FILE               Take a new file from REF of ${env.upstreamName}.
  merge REF [FILE...]           Take the changes of REF, keeping ${progress}.
  annotate [--fix] FILE...      Run the tests and add ${todo} to failing items.
                                With --fix, remove ${todo} of the items which
                                pass, or are skipped by ONLY.

  --upstream=DIR  The clone of ${env.upstreamName} (default: $${env.upstreamEnv}).
  --dir=DIR       Where the xhf files and UPSTREAM are (default: ${env.dir}).
`
}

function git(env: Env, args: string[]): string {
  if (! env.upstream) {
    throw new UsageError(`Where is the clone of ${env.upstreamName}?`
      + ` Give --upstream=DIR or $${env.upstreamEnv}.`)
  }
  return execFileSync('git', ['-C', env.upstream, ...args], {
    encoding: 'utf-8', maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'inherit']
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
  return git(env, ['rev-parse', '--verify', `${ref}:${env.upstreamDir}/${file}`]).trim()
}

function refCommit(env: Env, ref: string): string {
  return git(env, ['rev-parse', '--verify', `${ref}^{commit}`]).trim()
}

function status(env: Env, files: string[], ref?: string): boolean {
  const progress = progressNames(env.lang).join('/')
  let ok = true
  for (const {file, blob} of entriesFor(env, files)) {
    const notes = []
    if (blobOf(stripProgress(readLocal(env, file), env.lang)) !== blob) {
      ok = false
      notes.push(`DIFFERS from its base in more than ${progress}`)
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
  const progress = progressNames(env.lang).join('/')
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
      env.lang
    )
    writeFileSync(path.join(env.dir, file), text)
    writeFileSync(upstreamPath(env), updateUpstream(readUpstream(env), {file, commit, blob}))

    console.log(`${file}: merged. ${progress} kept in ${report.kept} items.`)
    if (report.changed.length) {
      console.log(`  Changed in upstream (check their ${progress}):`)
      report.changed.forEach(item => console.log(`    ${item}`))
    }
    if (report.dropped.length) {
      console.log(`  Gone from upstream (their ${progress} are dropped):`)
      report.dropped.forEach(({item, progress}) =>
        console.log(`    ${item}: ${progress.join(' / ')}`))
    }
    console.log(`  Run 'annotate --fix ${file}' next.`)
  }
}

async function annotateFile(env: Env, fileArg: string, fix: boolean): Promise<void> {
  const todo = `TODO[${env.lang}]`
  const fn = existsSync(fileArg) ? fileArg : path.join(env.dir, fileArg)
  const outcome = await env.runTests(fn)
  const src = readFileSync(fn, 'utf-8')

  // TODO[lang] of these items is of no use.
  const hasTodo = itemsWithTodo(src, env.lang)
  const stale = [
    ...outcome.todoPassed.map(item => ({...item, reason: 'passes'})),
    // An item out of the scope of the language is never run, so its TODO[lang]
    // means nothing. SKIP[lang] is different: it may be a TODO which can't be run yet.
    ...outcome.outOfScope.filter(item => hasTodo.has(item.lineno))
  ].sort((a, b) => a.lineno - b.lineno)

  const note: Annotation = {
    add: new Map(outcome.failures.map(({lineno, reason}) => [lineno, reason])),
    remove: new Set(fix ? stale.map(({lineno}) => lineno) : [])
  }
  if (note.add.size || note.remove.size) {
    writeFileSync(fn, annotate(src, note, env.lang))
  }

  console.log(`${path.basename(fn)}: ${outcome.passed} passed, ${outcome.todo} todo,`
    + ` ${outcome.skipped} skipped, ${todo} added to ${note.add.size} items.`)
  for (const {lineno, title, reason} of outcome.failures) {
    console.log(`  + ${lineno}: ${title}: ${reason}`)
  }
  if (stale.length) {
    console.log(fix ? `  ${todo} removed:` : `  ${todo} of no use (--fix removes it):`)
    for (const {lineno, title, reason} of stale) {
      console.log(`  - ${lineno}: ${title} (${reason})`)
    }
  }
}

/** Runs a subcommand, and returns the exit code. */
export async function runCli(config: SyncConfig, argv: string[]): Promise<number> {
  const env: Env = {...config, upstream: process.env[config.upstreamEnv]}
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
  if (opts.upstream != null) env.upstream = opts.upstream
  if (opts.dir != null) env.dir = opts.dir
  const unknown = Object.keys(opts).filter(name => ! ['upstream', 'dir', 'ref', 'fix'].includes(name))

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
      console.error(`${error.message}\n\n${usage(env)}`)
      return 2
    }
    console.error(error instanceof Error ? error.message : error)
    return 1
  }
}
