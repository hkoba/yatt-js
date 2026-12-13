import {macro_foreach} from './foreach.ts'

import type {MacroDict, EntMacroDict} from '../macro.ts'

import {macro_my} from './my.ts'

import {macro_if} from './if.ts'

import {entmacro_defined} from './ent_defined.ts'
import {entmacro_coalesce} from './ent_coalesce.ts'
import {entmacro_lexpand} from './ent_lexpand.ts'

export const builtinMacros: MacroDict = {
  "macro_if": macro_if,
  "macro_my": macro_my,
  "macro_foreach": macro_foreach
}

export const builtinEntMacros: EntMacroDict = {
  "entmacro_defined": entmacro_defined,
  "entmacro_coalesce": entmacro_coalesce,
  "entmacro_lexpand": entmacro_lexpand
}
