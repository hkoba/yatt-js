// 組み込み entity 関数の表。本体は src/yatt/entities.ts にある。
// コンパイラはこの表だけを見る (本体を import しない)。

import type {EntFnMeta, EntFnTable} from './context.ts'

const sourceFile = new URL('../yatt/entities.ts', import.meta.url).pathname

const pure: EntFnMeta = {
  target: 'shared', takesCON: false, isAsync: false, sourceFile
}

export const builtinEntFns: EntFnTable = {
  val: pure,
  concat: pure,
  default: pure,
  join: pure,
  format: pure,
  url_encode: pure,
  alternative: pure,
  breakpoint: pure,
}

// entity の名前から、js の関数名を得る。js の予約語は関数名に使えないので、
// 末尾に _ を付ける (&yatt:default(...); → default_)。
export function entFnJsName(name: string): string {
  return RESERVED.has(name) ? name + '_' : name
}

const RESERVED = new Set([
  'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger',
  'default', 'delete', 'do', 'else', 'enum', 'export', 'extends', 'false',
  'finally', 'for', 'function', 'if', 'import', 'in', 'instanceof', 'new',
  'null', 'return', 'super', 'switch', 'this', 'throw', 'true', 'try',
  'typeof', 'var', 'void', 'while', 'with', 'yield', 'let', 'static',
  'await', 'async',
])
