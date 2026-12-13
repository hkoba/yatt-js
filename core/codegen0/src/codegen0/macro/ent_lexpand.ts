import type {CGenEntMacro} from '../macro.ts'
import type {CodeFragment} from '../codefragment.ts'
import {generate_entlist} from '../widget/entity/generate.ts'

// &yatt:join(-,:lexpand(:x)); の :lexpand(:x) → ...((x) ?? [])
// list を、引数の並びに展開する。値を返す式ではないので、引数や
// 配列の要素の位置でだけ使える。
export const entmacro_lexpand: CGenEntMacro = (ctx, scope, node) => {
  if (node.elements.length !== 1) {
    ctx.token_error(node, `lexpand() takes exactly 1 argument, got ${node.elements.length}`)
  }
  const [expr] = generate_entlist(ctx, scope, node.elements, {})
  const result: CodeFragment[] = ['...((', expr, ') ?? [])']
  return result
}
