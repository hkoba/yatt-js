// Language specific overrides of xhf spec tests: FIELD[lang] and ONLY.
//
// This is a port of resolve_lang_fields in YATT::Lite::Test::XHFTest
// (YATT::Lite GH-312). Rules and error messages are kept same as it,
// since the xhf files are shared between the implementations.

import type {XHF_Field} from '@yatt/xhf'

export const KNOWN_LANGS = ['perl', 'js', 'go'] as const
export type Lang = typeof KNOWN_LANGS[number]

export type FieldKind = 'header' | 'item'

// Expectations are resolved as a group.
const GROUP_FIELDS = ['OUT', 'ERROR', 'ERROR_BODY']

const LANG_FIELDS: Record<FieldKind, string[]> = {
  item: [...GROUP_FIELDS, 'SKIP', 'TODO', 'PERL_MINVER', 'REQUIRE'],
  header: ['YATT_CONFIG', 'YATT_RC'],
}

// Fields which can appear multiple times. Their values are always arrays.
const MULTI_FIELDS: Record<FieldKind, string[]> = {
  item: ['TAG', 'REQUIRE'],
  header: [],
}

// Same as the fields of YATT::Lite::Test::XHFTest::Item and t/lite_xhf.t.
const KNOWN_FIELDS: Record<FieldKind, string[]> = {
  item: [
    'FILE', 'TITLE', 'BREAK', 'SKIP', 'TODO', 'PERL_MINVER',
    'WIDGET', 'RANDOM', 'IN', 'PARAM', 'OUT', 'ERROR', 'ERROR_BODY',
    'REQUIRE', 'TAG', 'CON_CLASS', 'ONLY',
  ],
  header: [
    'filename', 'ext', 'encoding',
    'VFS_CONFIG', 'YATT_CONFIG', 'YATT_RC', 'ONLY_UTF8',
  ],
}

export class XhfSpecError extends Error {
  override name = 'XhfSpecError'
}

export function checkLang(lang: string, where: string): Lang {
  if (! (KNOWN_LANGS as readonly string[]).includes(lang)) {
    throw new XhfSpecError(
      `Unknown language '${lang}' in ${where} (known languages: ${KNOWN_LANGS.join(' ')})`
    )
  }
  return lang as Lang
}

export type ResolvedFields = {[k: string]: unknown}

/**
 * Resolves FIELD[lang] and ONLY of one paragraph for `lang`.
 * Subscripts for other languages are checked too, so that mistakes are
 * found by any of the implementations.
 */
export function resolveLangFields(
  kind: FieldKind, fields: XHF_Field[], lang: Lang, filename: string
): ResolvedFields {
  const at = (lineno: number) => `at ${filename} line ${lineno}`
  const allowed = new Set(LANG_FIELDS[kind])
  const group = new Set(GROUP_FIELDS)
  const multi = new Set(MULTI_FIELDS[kind])
  const known = new Set(KNOWN_FIELDS[kind])

  // XHF reader returns duplicate keys as they are (like mail headers).
  // Here, they are multiple values only for fields declared so.
  // Others are errors, since they are mostly missing paragraph separators.
  const seen = new Map<string, [string, unknown]>()
  const plain: [string, unknown][] = []
  const override: [string, unknown][] = []
  let groupOverridden = false

  const add = (
    list: [string, unknown][], key: string, base: string, value: unknown, lineno: number
  ) => {
    const found = seen.get(key)
    if (found) {
      if (! multi.has(base)) {
        throw new XhfSpecError(`Duplicate XHF test field '${key}' ${at(lineno)}`)
      }
      (found[1] as unknown[]).push(...listValue(value))
    } else {
      const entry: [string, unknown] = [base, multi.has(base) ? listValue(value) : value]
      seen.set(key, entry)
      list.push(entry)
    }
  }

  for (const {name, value, lineno} of fields) {
    const subscripted = name.match(/^([^\[\]]*)\[/)
    if (subscripted) {
      const base = subscripted[1]
      const sub = name.match(/^[^\[\]]+\[([^\[\]]*)\]$/)?.[1]
      if (sub == null) {
        throw new XhfSpecError(`Invalid subscript in XHF test field '${name}' ${at(lineno)}`)
      }
      checkLang(sub, `XHF test field '${name}' ${at(lineno)}`)
      if (! allowed.has(base)) {
        throw new XhfSpecError(
          `XHF test ${kind} field '${base}' can't have language subscript: '${name}' ${at(lineno)}`
        )
      }
      add(sub === lang ? override : [], name, base, value, lineno)
      if (sub === lang && group.has(base)) {
        groupOverridden = true
      }
    } else {
      if (! known.has(name)) {
        const hint = name.match(/^(\w+)_JS$/) ? ` (use ${name.slice(0, -3)}[js] instead)` : ''
        throw new XhfSpecError(`Unknown XHF test ${kind} field '${name}' ${at(lineno)}${hint}`)
      }
      let v = value
      if (kind === 'item' && name === 'ONLY') {
        const only = typeof value === 'string' ? value.split(/\s+/).filter((s) => s !== '') : []
        if (! only.length) {
          throw new XhfSpecError(`Empty ONLY in XHF test ${at(lineno)}`)
        }
        for (const l of only) {
          checkLang(l, `ONLY ${at(lineno)}`)
        }
        v = only.join(' ')
      }
      add(plain, name, name, v, lineno)
    }
  }

  const overridden = new Set(override.map(([base]) => base))
  return Object.fromEntries([
    ...plain.filter(([base]) =>
      ! overridden.has(base) && ! (groupOverridden && group.has(base))
    ),
    ...override,
  ])
}

function listValue(value: unknown): unknown[] {
  if (value == null) {
    return []
  }
  return Array.isArray(value) ? [...value] : [value]
}

/** The reason to skip the item in `lang` because of its ONLY, if any. */
export function onlySkipReason(only: unknown, lang: Lang): string | undefined {
  if (typeof only !== 'string') {
    return undefined
  }
  return only.split(' ').includes(lang) ? undefined : `ONLY: ${only}`
}
