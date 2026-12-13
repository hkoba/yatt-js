import {type Node, type EntPathItem, type EntTerm, isVarOrCall
  , isEntPath
} from '../../../deps.ts'
import type {CodeGenContext, Part} from '../../context.ts'
import type {VarScope} from '../../varscope.ts'
import {escapeAsStringLiteral} from '../../escape.ts'

import {type CodeFragment, joinAsArray} from '../../codefragment.ts'
import type {Argument} from '../../template_context/index.ts'

import {find_entity} from '../../../part-finder/index.ts'
import {entFnJsName} from '../../../declaration/builtin_entfns.ts'

export function generate_entity<T extends Part>(
  ctx: CodeGenContext<T>, scope: VarScope, node: Node & {kind: 'entity'},
  options?: {need_runtime_escaping?: boolean}
): Argument {
  return generate_entpath(ctx, scope, node.path, options ?? {})
}

export function generate_entpath<T extends Part>(
  ctx: CodeGenContext<T>, scope: VarScope, path: EntPathItem[],
  {need_runtime_escaping}: {need_runtime_escaping?: boolean}
): Argument {
  const [head, ...rest] = path

  const result: CodeFragment[] = []

  const offset = 1; // Offset to skip ':' for :x, :fun(), ...

  // entmacro は、呼び出しの形のときだけ、変数や entity 関数より先に見る
  // （YATT::Lite と同じ順）。
  const entmacro = head.kind === "call"
    ? ctx.session.entmacro[`entmacro_${head.name}`]
    : undefined

  if (entmacro && head.kind === "call") {
    result.push(entmacro(ctx, scope, head))
  }
  else if (isVarOrCall(head)) {
    const variable = scope.lookup(head.name)
    if (variable != null) {
      if (head.kind === "call" && !variable.is_callable) {
        ctx.token_error(head, `Variable is not a callable: ${head.name}`);
      }
      if (variable.typeName === "html") {
        need_runtime_escaping = false;
      }
      result.push({kind: 'name', code: variable.varName, offset, source: head})
    } else {
      const entitySpec = find_entity(ctx.session, ctx.template, head.name)
      if (entitySpec == null) {
        // console.log(`entFns: `, ctx.session.entFns)
        ctx.token_error(head, `No such entity: ${head.name}`);
      }

      const args = head.kind === "call"
        ? generate_entlist(ctx, scope, head.elements, {})
        : [];

      if ('entity' in entitySpec) {
        // テンプレートの中で定義された entity。CON を第 1 引数に取る。
        // 他のテンプレートのものは、まだ呼べない。
        if (entitySpec.template !== ctx.template) {
          ctx.NIMPL(head)
        }
        if (ctx.hasThis) {
          result.push('$this.')
        }
        result.push(
          {kind: 'name', code: head.name, offset, source: head},
          '(', joinAsArray(', ', ['CON', ...args]), ')'
        )
      } else {
        const {meta} = entitySpec
        // 今の生成コードは server で動く。browser 用の entity は呼べない。
        if (meta.target === 'client') {
          ctx.token_error(
            head, `Entity ${head.name} is for the client and can't be called here`
          )
        }
        if (meta.isAsync) {
          result.push('await ')
        }
        result.push(
          `${ctx.entFnPrefix()}.`,
          {kind: 'name', code: entFnJsName(head.name), offset, source: head}
        )
        if (meta.thisCON) {
          result.push(`.apply(CON, [`, joinAsArray(', ', args), `])`)
        } else {
          result.push(
            '(', joinAsArray(', ', meta.takesCON ? ['CON', ...args] : args), ')'
          )
        }
      }
    }
  }
  else if (head.kind === "array") {
    // [a,b,...] は配列。
    result.push(
      '[', joinAsArray(', ', generate_entlist(ctx, scope, head.elements, {})), ']'
    )
  }
  else if (head.kind === "hash") {
    // {k,v,...} は、キーと値を交互に並べた辞書。
    const terms = generate_entlist(ctx, scope, head.elements, {})
    if (terms.length % 2 !== 0) {
      ctx.token_error(head, `Odd number of elements in {...}: ${terms.length}`)
    }
    const pairs: CodeFragment[] = []
    for (let i = 0; i < terms.length; i += 2) {
      pairs.push(['[', terms[i], ']: ', terms[i + 1]])
    }
    result.push('{', joinAsArray(', ', pairs), '}')
  }
  else {
    ctx.NIMPL(head)
  }

  for (const item of rest) {
    switch (item.kind) {
      case "prop": case "invoke": {
        result.push(".", {kind: 'name', code: item.name, offset, source: item})
        if (item.kind === "invoke") {
          result.push("(", joinAsArray(", ", generate_entlist(ctx, scope, item.elements, {})), ")")
        }
        break;
      }
      case "aref": {
        result.push("[", joinAsArray(", ", generate_entlist(ctx, scope, item.elements, {})), "]")
        break;
      }
      case "href": {
        result.push("[", joinAsArray("+", generate_entlist(ctx, scope, item.elements, {})), "]")
        break;
      }
      default: {
        ctx.NIMPL(item)
      }
    }
  }

  return {
    kind: "argument", need_runtime_escaping,
    items: result
  }
}

export function generate_entlist<T extends Part>(
  ctx: CodeGenContext<T>, scope: VarScope, nodeList: EntTerm[],
  options: {need_runtime_escaping?: boolean}
): CodeFragment[] {
  return nodeList.map(term => {
    if (isEntPath(term)) {
      return generate_entpath(ctx, scope, term, options).items
    } else {
      return {kind: 'other', code: escapeAsStringLiteral(term.text)
              , source: term}
    }
  })
}
