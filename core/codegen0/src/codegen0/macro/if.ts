import type {
  ElementNode,
  AttStringItem,
  BodyNode
} from '../../deps.ts'

import type {WidgetGenContext} from '../context.ts'
import type {CodeFragment} from "../codefragment.ts"
import type {VarScope} from '../varscope.ts'

import {generate_as_list} from '../template_context/list.ts'
import {generate_body, startsWithNl} from '../widget/body.ts'

import {isError} from '../../utils/isError.ts'

import {collect_arg_spec} from './foreach.ts'

// type IfUnless = {ok: Partial<{"if": AttValue, "unless": AttValue}>} | {err: string, value: (AttItem | AttElement)}


export async function macro_if(
  ctx: WidgetGenContext,
  scope: VarScope,
  node: ElementNode,
  _option?: {fragment?: boolean}
) {
  const output: CodeFragment[] = []

  // console.log(`if: `, node)

  const primary = collect_arg_spec(node.attlist, ['if', 'unless'])
  if (isError(primary))
    ctx.token_error(primary.value, primary.err)

  const armList: [string, AttStringItem[] | undefined, string, BodyNode[]][] = []

  // console.log(`ok:`, primary.ok)

  if (primary.ok.if) {
    if (primary.ok.if.shape !== "string" || !primary.ok.if.quoted) {
      ctx.NIMPL(primary.ok.if.node)
    }
    if (! node.children) {
      ctx.token_error(node, `yatt:if must have body`)
    }
    armList.push(["if (", primary.ok.if.children, ")", node.children]);
  }
  else if (primary.ok.unless) {
    ctx.NIMPL(primary.ok.unless.node)
  }
  else {
    ctx.NIMPL(node)
  }

  if (node.footer) {
    // console.log(`footer:`, node.footer)
    for (const elem of node.footer) {
      const [_, kw] = elem.path
      if (kw !== "else") {
        ctx.token_error(elem, `Unknown option for <${elem.path.join(":")}>: ${kw}`)
      }
      if (! elem.children) {
        ctx.token_error(node, `:yatt:else must have body`)
      }

      const arm = collect_arg_spec(elem.attlist, ['if', 'unless'])

      if (isError(arm)) {
        ctx.NIMPL(elem)
      }
      else if (arm.ok.if) {
        if (arm.ok.if.shape !== "string" || !arm.ok.if.quoted) {
          ctx.NIMPL(arm.ok.if.node)
        }
        armList.push(["else if (", arm.ok.if.children, ")", elem.children])
      }
      else if (arm.ok.unless) {
        ctx.NIMPL(arm.ok.unless.node)
      }
      else {
        armList.push(["else", undefined, "", elem.children])
      }
    }
  }

  // </yatt:if> の直後が改行かどうか。内側の生成で書き換わる前に読む。
  const elemNlFollows = ctx.elemNlFollows
  for (let i = 0; i < armList.length; i++) {
    const [pre, guard, post, body] = armList[i];
    // この節を閉じるタグ (<:yatt:else/> か </yatt:if>) の直後が改行か。
    const next = armList[i + 1]
    const closeNl = next ? startsWithNl(ctx, next[3][0]) : elemNlFollows
    output.push(pre, guard ? generate_as_list(ctx, scope, guard) : "", post)
    output.push(' {', await generate_body(ctx, scope, body, {
      cutLeadingNl: true, bodyMode: true, closeNl
    }), '}')
  }

  return {output}
}
