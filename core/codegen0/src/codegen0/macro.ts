import type {ElementNode, EntPathItem} from '../deps.ts'

import type {WidgetGenContext, CodeGenContext, Part} from './context.ts'

import type {VarScope} from './varscope.ts'

import type {CodeFragment} from './codefragment.ts'

export type CGenMacro = (
  ctx: WidgetGenContext, scope: VarScope, node: ElementNode
) => Promise<{output: CodeFragment, fragment?: any}>; // XXX: may need emitter abstraction

export type MacroDict = {[k: `macro_${string}`]: CGenMacro}

// entmacro: `&yatt:NAME(...);` の形の entity を、コンパイル時に式へ展開する。
// 引数は評価前のノードのまま渡す（`if` のように、引数ごとに生成の仕方を
// 変えたいものがあるため）。式にするには generate_entlist を使う。
export type EntCallNode = Extract<EntPathItem, {name: string, elements: unknown}>

export type CGenEntMacro = (
  ctx: CodeGenContext<Part>, scope: VarScope, node: EntCallNode
) => CodeFragment[]

export type EntMacroDict = {[k: `entmacro_${string}`]: CGenEntMacro}
