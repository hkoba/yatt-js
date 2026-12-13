import {
  type AttItem,
  ScanningContext
} from '../deps.ts'

import type {YattParams, YattConfig} from '../config.ts'

import type {SourceRegistry, SourceLoader} from './registry.ts'

import type { Part } from './part.ts'

import type { VarTypeMap } from './vartype.ts'

import type { TemplateDeclaration } from './types.ts'
import type { SessionTarget } from "@yatt/lrxml";

import type {OutputItem} from '../codegen0/output.ts'
import { ParserContext, ParserSession } from "../../../lrxml/src/context.ts";

export type YattBuildConfig = YattConfig & {
  builders?: BuilderMap
  declCache?: DeclTree
  sourceCache?: SourceRegistry
  sourceLoader?: SourceLoader
  varTypeMap?: VarTypeMap
  entFns?: EntFnTable
}

// entity 関数について、コンパイラが知っておくこと。
export type EntFnMeta = {
  // どこで動く関数か。server の生成コードから client のものは呼べない。
  target: 'shared' | 'server' | 'client'
  // 第 1 引数に CON を取るか。
  takesCON: boolean
  isAsync: boolean
  // 関数を定義しているファイル。
  sourceFile: string
  // 古い規約 (CON を this で受ける) の関数。`NAME.apply(CON, [...])` で呼ぶ。
  // gas-clasp の entity 定義ファイルを移行するまでの間だけ使う。
  thisCON?: boolean
}

export type EntFnTable = {[k: string]: EntFnMeta}

export function isBuilderSession(arg: YattBuildConfig | BuilderRequestSession)
: arg is BuilderRequestSession {
  return (arg as BuilderRequestSession).params != null
}

export type BuilderMap = Map<string, DeclarationProcessor>;

export interface DeclarationProcessor {
  readonly kind: string;
  process(
    ctx: BuilderContext, template: TemplateDeclaration, attlist: AttItem[]
  ): Promise<[Part, AttItem[]] | undefined>
}

// Session は３階層にすべきか…
// single-file, visited(per request), shared(persistent)

export type BuilderSettings = {
  builders: BuilderMap
  params: YattParams
  varTypeMap: VarTypeMap
  declCache: DeclTree
  sourceCache: SourceRegistry
  entFns: EntFnTable
  templateFolderMap: Map<string, string>
  allowedRouteMethodSet: Set<string>
}


export type BuilderRequestItems = {
  tested: Map<string, number | undefined>; // path => mtimeMs
  visited: Set<string>
  output: Map<string, OutputRecord>
  declDepth: number
}

// XXX: ../codegen0/output.ts: TranspileOutput と統合する？
export type OutputRecord = {
  runtimeNamespace: string
  modName: string
  output: OutputItem
}

export type BuilderRequestSession = BuilderSettings & BuilderRequestItems

export type TargetedBuilderSession = BuilderRequestSession & SessionTarget

export type DeclTree = Map<string, TemplateDeclaration>
import type {DeclEntry} from './types.ts'
export type DeclState = DeclEntry & {source: string, updated: boolean}

export type BuilderContext = BuilderContextClass<TargetedBuilderSession>

export class BuilderContextClass<S extends TargetedBuilderSession>
extends ScanningContext<S> {
  public debug: number = 0
  constructor(session: S,
              index: number = 0,
              start: number = 0,
              end: number = session.source.length,
              parent?: BuilderContextClass<S>) {
    super(session, index, start, end, parent)
    if (session.params.debug.declaration !== undefined) {
      this.debug = session.params.debug.declaration
    }
  }

  parserContext(): ParserContext {
    const session: ParserSession = {
      patterns: {},
      params: this.session.params,
      filename: this.session.filename,
      source: this.session.source
    }
    return new ParserContext(session, this.index, this.start, this.end)
  }

  is_body_argument(name: string): boolean {
    return this.session.params.body_argument_name === name
  }
  body_argument_name(): string {
    return this.session.params.body_argument_name;
  }

  copy_array<T>(ary: T[]): T[] {
    return Object.assign([], ary)
  }
}

export function indent(session: BuilderRequestSession): string {
  return "  ".repeat(session.declDepth)
}

export class DeclarationScope {
  savedDeclDepth: number
  constructor(public session: BuilderRequestSession, newDepth?: number) {
    this.savedDeclDepth = session.declDepth
    if (newDepth != null) {
      session.declDepth = newDepth
    } else {
      session.declDepth++
    }
  }

  reset(): void {
    this.session.declDepth = this.savedDeclDepth + 1
  }

  [Symbol.dispose]() {
    this.session.declDepth = this.savedDeclDepth
  }
}

export async function testFileCache(session: BuilderRequestSession, fn: string): Promise<boolean> {
  if (session.tested.has(fn)) {
    return session.tested.get(fn) != null
  } else {
    const tester = session.sourceCache.tester;
    if (! tester) {
      return session.sourceCache.has(fn)
    }
    const maybeMtime = await tester(fn)
    session.tested.set(fn, maybeMtime)
    return maybeMtime != null
  }
}
