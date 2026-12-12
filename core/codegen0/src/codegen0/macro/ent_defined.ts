import type {CodeFragment} from '../codefragment.ts'
import type {CGenEntMacro} from '../macro.ts'

import {generate_entlist} from '../widget/entity/generate.ts'

// &yatt:defined(:x); => ((x != null) ? 1 : 0)
//
// 値が渡されているかを調べる、言語をまたいで使える書き方。
// js では undefined と null の両方を「渡されていない」として扱う。
// YATT::Lite の entity_defined (defined $val ? 1 : 0) と出力を揃えるために
// 1 / 0 を返す。条件式でもそのまま使える (!0 は真、!1 は偽)。
export const entmacro_defined: CGenEntMacro = (ctx, scope, node) => {
  if (node.elements.length !== 1) {
    ctx.token_error(
      node, `defined() takes exactly 1 argument, got ${node.elements.length}`
    )
  }
  const [expr] = generate_entlist(ctx, scope, node.elements, {})
  const result: CodeFragment[] = ['((', expr, ' != null) ? 1 : 0)']
  return result
}
