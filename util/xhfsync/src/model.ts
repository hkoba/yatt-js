// Text operations of xhfsync. No file or git access here.

import {
  splitItems, joinItems, itemText, type XHF_SourceItem, type XHF_SourceChunk
} from '@yatt/xhf'

// Subscript of the fields, like js of TODO[js].
export type Lang = string

// The copy of an xhf file is the upstream one plus these fields.
const PROGRESS_FIELDS = ['TODO', 'SKIP']

export function progressNames(lang: Lang): string[] {
  return PROGRESS_FIELDS.map(name => `${name}[${lang}]`)
}

function isProgress(chunk: XHF_SourceChunk, lang: Lang): boolean {
  return chunk.kind === 'field' && progressNames(lang).includes(chunk.name)
}

function isField(chunk: XHF_SourceChunk, name: string): boolean {
  return chunk.kind === 'field' && chunk.name === name
}

function titleOf(item: XHF_SourceItem): string | undefined {
  return item.chunks.find(chunk => isField(chunk, 'TITLE'))?.text
    .replace(/^TITLE:/, '').trim()
}

function describe(item: XHF_SourceItem): string {
  return `line ${item.lineno}` + (titleOf(item) != null ? ` "${titleOf(item)}"` : '')
}

type Stripped = {
  item: XHF_SourceItem
  // Removed progress fields, and where they were among the rest.
  progress: {at: number, text: string}[]
}

function stripItem(item: XHF_SourceItem, lang: Lang): Stripped {
  const chunks: XHF_SourceChunk[] = []
  const progress = []
  for (const chunk of item.chunks) {
    if (isProgress(chunk, lang)) {
      progress.push({at: chunks.length, text: chunk.text})
    } else {
      chunks.push(chunk)
    }
  }
  if (progress.length && ! chunks.some(chunk => chunk.kind === 'field')) {
    throw new Error(`An item has ${progressNames(lang).join('/')} only: ${describe(item)}`)
  }
  return {item: {...item, chunks}, progress}
}

/** The source without the progress fields of `lang`. Upstream has this. */
export function stripProgress(src: string, lang: Lang): string {
  return joinItems(splitItems(src).map(item => stripItem(item, lang).item))
}

export type MergeReport = {
  // Number of items which keep their progress fields as they were.
  kept: number
  // Items which changed in upstream. Their progress fields are kept, but may be stale.
  changed: string[]
  // Items which are gone from upstream, with their progress fields.
  dropped: {item: string, progress: string[]}[]
}

/**
 * Takes the new upstream, and puts the progress fields of `local` back to
 * the same items. `local` without the progress fields must be `base`.
 */
export function mergeUpstream(
  local: string, base: string, upstream: string, lang: Lang
): {text: string, report: MergeReport} {
  const olds = splitItems(local).map(item => stripItem(item, lang))
  if (joinItems(olds.map(old => old.item)) !== base) {
    throw new Error(
      `The local file differs from its base in more than ${progressNames(lang).join('/')}.`
        + ` Such changes must go to upstream first.`)
  }
  const news = splitItems(upstream)

  const pairs = alignItems(olds.map(old => old.item), news)

  const report: MergeReport = {kept: 0, changed: [], dropped: []}
  const oldOfNew = new Map<number, number>()
  for (const [oldIx, newIx] of pairs) {
    oldOfNew.set(newIx, oldIx)
  }
  const paired = new Set(pairs.map(([oldIx]) => oldIx))
  olds.forEach((old, oldIx) => {
    if (old.progress.length && ! paired.has(oldIx)) {
      report.dropped.push({
        item: describe(old.item),
        progress: old.progress.map(({text}) => text.trimEnd())
      })
    }
  })

  const result = news.map((item, newIx) => {
    const oldIx = oldOfNew.get(newIx)
    if (oldIx == null || ! olds[oldIx].progress.length) {
      return item
    }
    const old = olds[oldIx]
    if (itemText(old.item) === itemText(item)) {
      report.kept++
      return insertChunks(item, old.progress)
    }
    report.changed.push(describe(item))
    const at = defaultPosition(item)
    return insertChunks(item, old.progress.map(({text}) => ({at, text})))
  })

  return {text: joinItems(result), report}
}

// Pairs of [index of olds, index of news] for items which are taken as the same one.
function alignItems(olds: XHF_SourceItem[], news: XHF_SourceItem[]): [number, number][] {
  const same = lcs(olds.map(itemText), news.map(itemText))
  const pairs: [number, number][] = []
  // Items between the unchanged ones are paired by title, or by order
  // when the same number of items is left on both sides.
  let oldFrom = 0, newFrom = 0
  for (const [oldTo, newTo] of [...same, [olds.length, news.length] as [number, number]]) {
    const oldRest = range(oldFrom, oldTo), newRest = range(newFrom, newTo)
    for (const oldIx of [...oldRest]) {
      const title = titleOf(olds[oldIx])
      const newIx = title == null ? undefined
        : newRest.find(newIx => titleOf(news[newIx]) === title)
      if (newIx != null) {
        pairs.push([oldIx, newIx])
        oldRest.splice(oldRest.indexOf(oldIx), 1)
        newRest.splice(newRest.indexOf(newIx), 1)
      }
    }
    if (oldRest.length === newRest.length) {
      oldRest.forEach((oldIx, i) => pairs.push([oldIx, newRest[i]]))
    }
    if (oldTo < olds.length) {
      pairs.push([oldTo, newTo])
    }
    oldFrom = oldTo + 1; newFrom = newTo + 1
  }
  return pairs
}

function range(from: number, to: number): number[] {
  return Array.from({length: Math.max(0, to - from)}, (_, i) => from + i)
}

// Longest common subsequence, as pairs of indexes.
function lcs(a: string[], b: string[]): [number, number][] {
  const len = Array.from({length: a.length + 1}, () => new Array<number>(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      len[i][j] = a[i] === b[j] ? len[i+1][j+1] + 1 : Math.max(len[i+1][j], len[i][j+1])
    }
  }
  const pairs: [number, number][] = []
  let i = 0, j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      pairs.push([i, j]); i++; j++
    } else if (len[i+1][j] >= len[i][j+1]) {
      i++
    } else {
      j++
    }
  }
  return pairs
}

// New fields go right after TITLE, or before the first field.
function defaultPosition(item: XHF_SourceItem): number {
  const title = item.chunks.findIndex(chunk => isField(chunk, 'TITLE'))
  if (title >= 0) {
    return title + 1
  }
  const first = item.chunks.findIndex(chunk => chunk.kind === 'field')
  return first >= 0 ? first : item.chunks.length
}

function insertChunks(
  item: XHF_SourceItem, inserts: {at: number, text: string}[]
): XHF_SourceItem {
  const chunks: XHF_SourceChunk[] = []
  const put = (at: number) => {
    for (const ins of inserts) {
      if (ins.at !== at) continue
      const last = chunks[chunks.length - 1]
      if (last && ! last.text.endsWith('\n')) {
        // The last line of the file may lack the newline.
        chunks[chunks.length - 1] = {...last, text: last.text + '\n'}
      }
      chunks.push({kind: 'field', name: '', lineno: item.lineno, text: ins.text})
    }
  }
  item.chunks.forEach((chunk, i) => {
    put(i)
    chunks.push(chunk)
  })
  put(item.chunks.length)
  return {...item, chunks}
}

/** Line numbers of the items which have TODO[lang]. */
export function itemsWithTodo(src: string, lang: Lang): Set<number> {
  return new Set(splitItems(src)
    .filter(item => item.chunks.some(chunk => isField(chunk, `TODO[${lang}]`)))
    .map(item => item.lineno))
}

export type Annotation = {
  // Line number of the item -> reason, for items to get TODO.
  add: Map<number, string>
  // Line numbers of the items to lose TODO.
  remove: Set<number>
}

/** Adds and removes TODO[lang] of the items. Items are told by their line numbers in `src`. */
export function annotate(src: string, {add, remove}: Annotation, lang: Lang): string {
  const todo = `TODO[${lang}]`
  return joinItems(splitItems(src).map(item => {
    if (remove.has(item.lineno)) {
      return {...item, chunks: item.chunks.filter(chunk => ! isField(chunk, todo))}
    }
    const reason = add.get(item.lineno)
    if (reason == null || item.chunks.some(chunk => isField(chunk, todo))) {
      return item
    }
    const text = `${todo}: ${reason.split('\n')[0].trim()}`.trimEnd() + '\n'
    return insertChunks(item, [{at: defaultPosition(item), text}])
  }))
}

export type UpstreamEntry = {file: string, commit: string, blob: string}

/** Entries of the UPSTREAM file: `<file> <commit> <blob>` for each line. */
export function parseUpstream(text: string): UpstreamEntry[] {
  const entries = []
  for (const line of text.split('\n')) {
    if (line === '' || line.startsWith('#')) continue
    const [file, commit, blob, ...rest] = line.split(/\s+/)
    if (! blob || rest.length) {
      throw new Error(`Invalid line in UPSTREAM: ${line}`)
    }
    entries.push({file, commit, blob})
  }
  return entries
}

/** Replaces the line of the file, or adds it. Other lines stay as they are. */
export function updateUpstream(text: string, entry: UpstreamEntry): string {
  const line = `${entry.file} ${entry.commit} ${entry.blob}`
  const lines = text.split('\n')
  const ix = lines.findIndex(line => line.split(/\s+/)[0] === entry.file)
  if (ix >= 0) {
    lines[ix] = line
    return lines.join('\n')
  }
  return text + (text === '' || text.endsWith('\n') ? '' : '\n') + line + '\n'
}
