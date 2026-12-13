import type {CGenEntMacro} from '../macro.ts'
import {type CodeFragment, joinAsArray} from '../codefragment.ts'
import {generate_entlist} from '../widget/entity/generate.ts'

// &yatt:coalesce(:x,:y,...); → ((x) ?? (y) ?? '')
// 未定義 (undefined, null) ではない、最初の引数。空文字列や 0 は採用する。
export const entmacro_coalesce: CGenEntMacro = (ctx, scope, node) => {
  const exprs = generate_entlist(ctx, scope, node.elements, {})
  const terms: CodeFragment[] = exprs.map((expr): CodeFragment => ['(', expr, ')'])
  const result: CodeFragment[] = ['(', joinAsArray(' ?? ', [...terms, "''"]), ')']
  return result
}
