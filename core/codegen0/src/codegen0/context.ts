import type {YattConfig} from '../config.ts'

import type {
  YattBuildConfig,
  TemplateDeclaration, BuilderSettings, Part, Widget, Entity
} from '../declaration/index.ts'

import {
  BuilderContextClass, declarationBuilderSession,
  type BuilderRequestItems
} from '../declaration/index.ts'

export type {Part, Widget, Entity} from '../declaration/index.ts'

import type {MacroDict, EntMacroDict} from './macro.ts'

import {primaryNS, entFnPrefix} from '../config.ts'
import type { SessionTarget } from "@yatt/lrxml";

import {builtinMacros, builtinEntMacros} from './macro/index.ts'

export type CodeKind = 'namespace' | 'module' | 'populator'

export type YattCGenConfig = YattBuildConfig & {
  macro?: MacroDict
}

export type CGenSettings  = BuilderSettings & YattCGenConfig & {
  cgenStyle: CodeKind
  macro: MacroDict
  entmacro: EntMacroDict
}

export type CGenRequestSession = CGenSettings & BuilderRequestItems & {
  indentLevel: number
}

export type TargetedCGenSession = CGenRequestSession & SessionTarget & {
  templateName: string[]
  importDict: {[k: string]: TemplateDeclaration}
}

export function cgenSettings(
  cgenStyle: CodeKind, origConfig: YattConfig | YattCGenConfig
): CGenSettings {
  const builder_session = declarationBuilderSession(origConfig)
  const session: CGenSettings = {
    ...builder_session,
    cgenStyle,
    macro: Object.assign({}, builtinMacros, origConfig.macro ?? {}),
    // entmacro は組み込みだけ。config からはまだ渡せない。
    entmacro: {...builtinEntMacros},
  }

  return session;
}

export function freshCGenSession(base: CGenSettings)
: CGenRequestSession {
  const fresh = {
    ...base
    , tested: new Map
    , visited: new Set<string>
    , output: new Map
    , indentLevel: 0
    , declDepth: 0
  }
  return fresh
}

export type WidgetGenContext = CodeGenContext<Widget>
export type EntityGenContext = CodeGenContext<Entity>

export type CodeGenContext<T extends Part> = CodeGenContextClass<T>

export class CodeGenContextClass<
  PartT extends Part,
  S extends TargetedCGenSession = TargetedCGenSession
> extends BuilderContextClass<S> {

    public hasThis: boolean;

    // widget 呼び出しの body を生成している間は true (→ widget/body.ts)
    public noLastNewline: boolean = false;

    // いま生成している要素の (閉じ) タグの直後が改行かどうか。
    // 本体を生成する側 (if, widget 呼び出し) が、最初に読む (→ widget/body.ts)
    public elemNlFollows: boolean = false;

    constructor(
      public template: TemplateDeclaration, public part: PartT,
      session: S,
      params?: {hasThis?: boolean}
    ) {
      super(session, 0, 0, session.source.length)
      this.hasThis = params && params.hasThis != null ? params.hasThis : false;
    }

    primaryNS(): string {
      return primaryNS(this.session.params)
    }

    entFnPrefix(): string {
      return entFnPrefix(this.session.params)
    }

    addImport(template: TemplateDeclaration) {
      if (this.session.importDict[template.path] == null) {
        this.session.importDict[template.path] = template
      }
    }
}

export function indent(session: CGenRequestSession): string {
  return "  ".repeat(session.indentLevel)
}

export class IndentScope {
  savedIndentLevel: number
  constructor(public session: CGenRequestSession, newLevel?: number) {
    this.savedIndentLevel = session.indentLevel
    if (newLevel != null) {
      session.indentLevel = newLevel
    } else {
      session.indentLevel++
    }
  }

  reset(): void {
    this.session.indentLevel = this.savedIndentLevel + 1
  }

  [Symbol.dispose]() {
    this.session.indentLevel = this.savedIndentLevel
  }
}

export {finalize_codefragment} from './codefragment.ts'

