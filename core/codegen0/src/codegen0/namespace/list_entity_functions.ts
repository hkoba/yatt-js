#!/usr/bin/env -S deno run -RE

import {readFileSync} from 'node:fs'

import type {EntFnTable} from '../../declaration/context.ts'

type NamespaceMG = { body?: string }
type FunctionMG = { name?: string }

export function list_entity_functions(fileName: string, nsName: string): EntFnTable {
  const nsPat = nsName.replace(/\$/g, '\\$&')
  const patStr = `^namespace[ \t]+${nsPat}[ \t]+\\{\n(?<body>.*?)\n\\}`
  const re = new RegExp(patStr, 'mgs')

  const funcRe = /^[ \t]*export[ \t]+(?:async[ \t]+)?function[ \t]+(?<name>\w+)/mg

  const dict: EntFnTable = {}
  const script = readFileSync(fileName, {encoding: 'utf-8'})
  let m
  while ((m = re.exec(script))) {
    const mg = m.groups as NamespaceMG
    if (! mg.body)
      continue
    let f
    while ((f = funcRe.exec(mg.body))) {
      const fn = f.groups as FunctionMG
      if (! fn.name)
        continue
      // 正規表現では引数の形が分からないので、古い規約 (CON を this で
      // 受ける) の関数として扱う。
      dict[fn.name] = {
        target: 'server', takesCON: true, isAsync: false,
        sourceFile: fileName, thisCON: true
      }
    }
  }
  return dict
}

if (import.meta.main) {
  const process = await import("node:process")
  const [fileName, nsName] = process.argv.slice(2)
  console.log(list_entity_functions(fileName, nsName ?? '$yatt'))
}
