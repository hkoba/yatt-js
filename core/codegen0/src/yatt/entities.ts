// 組み込み entity のうち、関数として実行時に呼ばれるもの。
// YATT::Lite の Lite/Entities.pm に当たる。
//
// - 生成コードは `$yatt.NAME(...)` の形で呼ぶ。プロジェクトの entity と同じ
//   置き場所なので、同じ名前の entity を定義すれば差し替えられる。
// - ここに関数を足したら、コンパイラ側の表
//   (src/declaration/builtin_entfns.ts) にも足す。
// - gas-clasp へは namespace に包んでコピーするので、import は書かない。
// - 式 1 つに展開できるものは、関数ではなく entmacro にする
//   (src/codegen0/macro/)。

// 引数をそのまま返す。entity の path 式を試すためのもの。
export function val(value?: unknown): unknown {
  return value
}

export function concat(...list: unknown[]): string {
  return list.map(toText).join('')
}

// &yatt:default(...); の実体。default は js の予約語なので、関数名には
// 末尾に _ を付ける (→ entFnJsName)。
// 未定義でも空文字列でもない、最初の引数を返す (0 は採用する)。
export function default_(...list: unknown[]): unknown {
  for (const value of list) {
    if (value != null && value !== '') return value
  }
  return ''
}

// 未定義と空文字列の要素は飛ばす。
export function join(sep: unknown, ...list: unknown[]): string {
  return list.filter((v) => v != null && v !== '').map(toText).join(toText(sep))
}

// sprintf の一部: %s %d %i %u %f %e %g %x %X %o %b %c %% と、
// 位置指定 (%2$s)、フラグ (- + 0 空白)、幅、精度。
export function format(fmt: unknown, ...args: unknown[]): string {
  let next = 0
  return toText(fmt).replace(
    /%(?:(\d+)\$)?([-+ 0]*)(\d+)?(?:\.(\d+))?([sdiufFeEgGxXobc%])/g,
    (_all, pos, flags: string, width, precision, conv: string) => {
      if (conv === '%') return '%'
      const arg = pos != null ? args[Number(pos) - 1] : args[next++]
      const prec = precision != null ? Number(precision) : undefined
      let body: string
      let numeric = true
      switch (conv) {
        case 's':
          body = toText(arg)
          if (prec != null) body = body.substring(0, prec)
          numeric = false
          break
        case 'c':
          body = String.fromCodePoint(Number(arg) || 0)
          numeric = false
          break
        case 'd': case 'i': case 'u':
          body = String(Math.trunc(Number(arg) || 0))
          break
        case 'f': case 'F':
          body = (Number(arg) || 0).toFixed(prec ?? 6)
          break
        case 'e': case 'E':
          body = (Number(arg) || 0).toExponential(prec ?? 6)
            .replace(/e([-+])(\d)$/, 'e$10$2')
          if (conv === 'E') body = body.toUpperCase()
          break
        case 'g': case 'G':
          body = String(Number((Number(arg) || 0).toPrecision(prec || 6)))
          if (conv === 'G') body = body.toUpperCase()
          break
        case 'x': body = Math.trunc(Number(arg) || 0).toString(16); break
        case 'X': body = Math.trunc(Number(arg) || 0).toString(16).toUpperCase(); break
        case 'o': body = Math.trunc(Number(arg) || 0).toString(8); break
        default: body = Math.trunc(Number(arg) || 0).toString(2); break
      }
      if (numeric && !body.startsWith('-')) {
        if (flags.includes('+')) body = '+' + body
        else if (flags.includes(' ')) body = ' ' + body
      }
      const w = width != null ? Number(width) : 0
      if (body.length >= w) return body
      if (flags.includes('-')) return body.padEnd(w)
      if (flags.includes('0') && numeric) {
        const sign = /^[-+ ]/.test(body) ? body[0] : ''
        return sign + body.substring(sign.length).padStart(w - sign.length, '0')
      }
      return body.padStart(w)
    }
  )
}

// URL の中に置く値を encode する。読みやすさのため / と : はそのまま残す。
// 空白は + にする。
export function url_encode(...list: unknown[]): string {
  return list.filter((v) => v != null).map((v) =>
    Array.from(new TextEncoder().encode(toText(v)), (byte) => {
      const chr = String.fromCharCode(byte)
      if (chr === ' ') return '+'
      return /[A-Za-z0-9\-_.!~*'()\/:]/.test(chr)
        ? chr : '%' + byte.toString(16).toUpperCase().padStart(2, '0')
    }).join('')
  ).join('')
}

// list の中で、value ではない最初の要素を返す (二者択一の切り替え用)。
export function alternative(value: unknown, list: unknown[]): unknown {
  return value != null
    ? list.find((v) => toText(value) !== toText(v))
    : list.find((v) => v != null)
}

// テンプレートの中に debugger の停止位置を置く。何も出力しない。
export function breakpoint(): string {
  // deno-lint-ignore no-debugger
  debugger
  return ''
}

function toText(value: unknown): string {
  return value == null ? '' : String(value)
}
