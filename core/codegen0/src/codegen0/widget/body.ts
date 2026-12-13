import type {Node} from '../../deps.ts'
import type {WidgetGenContext} from '../context.ts'
import type {VarScope} from '../varscope.ts'
import {escapeAsStringLiteral} from '../escape.ts'
import {indent} from '../context.ts'

import {generate_element} from './element/generate.ts'
import {generate_entity} from './entity/generate.ts'

import type {CodeFragment} from '../codefragment.ts'

import {as_print} from '../template_context/print.ts'

// 改行と字下げの扱いは YATT::Lite (CGen::Perl の as_print, cut_next_nl。
// yatt_lite GH-326) に合わせてある。テンプレートを読みやすく書くための
// 改行や字下げが、出力に残らないようにするための規則:
//
// 1. 開きタグ直後の改行は出さない (cutLeadingNl)。
//    <yatt:if ...>\n, <:yatt:else/>\n, <yatt:foreach ...>\n, <yatt:foo>\n
// 2. 要素の直前にある、空白とタブだけの text (字下げ) は出さない。
// 3. 要素 (<yatt:foo/>, </yatt:foo>) の直後にある、改行だけの text は
//    出さない。落とすのは 1 つだけ。part の最後の一個だけは残す。
//    entity (&yatt:...;) の直後の改行は残す。
// 4. widget 呼び出しの body では、最後の改行を出さない (noLastNewline)。
//    この指定は、内側の <yatt:if> の各分岐にも引き継がれる。
//    <yatt:foreach> の中では解除される。
// 5. 要素の本体 (bodyMode) の最後にある、行頭からの字下げ (閉じタグや
//    <:yatt:else/> の前の字下げ) は出さない。そのタグの直後が改行なら
//    (closeNl)、「字下げ + タグ + 改行」をまとめて改行 1 つとして出す。
export type BodyOptions = {
  // 先頭の「改行だけの text」を落とす。それが唯一の node なら残す。
  cutLeadingNl?: boolean
  // 最後の改行を落とすかどうか。省略時は外側の指定を引き継ぐ。
  noLastNewline?: boolean
  // 最後の「空白とタブだけの text」(閉じタグの字下げ) を、無条件に落とす。
  dropTrailingIndent?: boolean
  // 要素の本体 (if の各節、foreach の本体、widget 呼び出しの body) であること。
  bodyMode?: boolean
  // この本体を閉じるタグの直後が改行であること。
  closeNl?: boolean
}

function isTextMatching(
  ctx: WidgetGenContext, node: Node | undefined, re: RegExp
): boolean {
  return node != null && node.kind === 'text' && re.test(ctx.range_text(node))
}

const RE_LONE_NL = /^\r?\n$/
const RE_INDENT = /^[ \t]+$/

const RE_LEADING_NL = /^\r?\n/

// node が改行で始まる text かどうか。
export function startsWithNl(ctx: WidgetGenContext, node: Node | undefined): boolean {
  return isTextMatching(ctx, node, RE_LEADING_NL)
}

export async function generate_body(
  ctx: WidgetGenContext,
  scope: VarScope,
  nodeList: Node[],
  options: BodyOptions = {}
): Promise<CodeFragment>
{
  const savedNoLastNewline = ctx.noLastNewline
  if (options.noLastNewline != null) {
    ctx.noLastNewline = options.noLastNewline
  }
  try {
    return await generate_body_1(ctx, scope, nodeList, options)
  } finally {
    ctx.noLastNewline = savedNoLastNewline
  }
}

async function generate_body_1(
  ctx: WidgetGenContext,
  scope: VarScope,
  nodeList: Node[],
  options: BodyOptions
): Promise<CodeFragment>
{
  const nodes = nodeList.slice()
  if (options.cutLeadingNl && nodes.length > 1
      && isTextMatching(ctx, nodes[0], RE_LONE_NL)) {
    nodes.shift()
  }
  if (options.dropTrailingIndent
      && isTextMatching(ctx, nodes[nodes.length - 1], RE_INDENT)) {
    nodes.pop()
  }

  const bodyMode = options.bodyMode ?? false
  const program: CodeFragment = []
  let pendingIndent = false
  // 直前が (出力した、または落とした) 改行かどうか。
  let atBol = false
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]
    if (node.kind === 'comment') continue
    if (pendingIndent) {
      program.push(indent(ctx.session))
      pendingIndent = false
    }
    switch (node.kind) {
      case "attelem":
      case "lcmsg": {
        ctx.NIMPL(node);
        break;
      }
      case "pi": {
        const inner = ctx.range_text(node.innerRange)
        let match
        if (!(match = inner.match(/^=(==)?/))) {
          program.push({kind: 'other', code: inner + ";", source: node})
        } else {
          const need_runtime_escaping = match[0].length == 1;
          program.push(as_print(ctx, {
            kind: 'argument',
            items: inner.substring(match[0].length),
            need_runtime_escaping
          }))
        }
        atBol = false
        break;
      }
      case "text": {
        let text = ctx.range_text(node)
        // 要素の直前の字下げは出さない。
        if (RE_INDENT.test(text) && nodes[i + 1]?.kind === 'element') {
          break;
        }
        // 閉じタグの前の、行頭からの字下げ。
        if (bodyMode && atBol && i === nodes.length - 1
            && RE_INDENT.test(text)) {
          if (options.closeNl) {
            program.push(as_print(ctx, {
              kind: 'argument', items: escapeAsStringLiteral("\n"),
            }))
          }
          break;
        }
        atBol = /\n$/.test(text)
        if (ctx.noLastNewline && i === nodes.length - 1) {
          text = text.replace(/\r?\n$/, '')
        }
        if (text !== '') {
          program.push(as_print(ctx, {
            kind: 'argument',
            items: escapeAsStringLiteral(text),
          }))
        }

        if (node.lineEndLength) {
          program.push("\n");
          pendingIndent = true;
        }
        break;
      }
      case "element": {
        const savedElemNlFollows = ctx.elemNlFollows
        ctx.elemNlFollows = startsWithNl(ctx, nodes[i + 1])
        try {
          program.push(await generate_element(ctx, scope, node));
        } finally {
          ctx.elemNlFollows = savedElemNlFollows
        }
        // 直後の改行を 1 つ落とす。part の最後の一個だけは残す。
        if (isTextMatching(ctx, nodes[i + 1], RE_LONE_NL)
            && (bodyMode || i + 1 < nodes.length - 1)) {
          i++
          program.push("\n");
          pendingIndent = true;
          atBol = true
        } else {
          atBol = false
        }
        break;
      }
      case "entity":
        program.push(as_print(ctx, generate_entity(ctx, scope, node, {
          need_runtime_escaping: true
        })));
        atBol = false
        break;
      default:
        ctx.NEVER();
    }
  }

  // console.log(`body program:`, program)

  return program;
}
