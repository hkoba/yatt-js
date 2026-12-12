export {runCli} from './cli.ts'
export type {SyncConfig, TestOutcome, ItemRef} from './cli.ts'
export {
  stripProgress, mergeUpstream, annotate, itemsWithTodo, progressNames,
  parseUpstream, updateUpstream
} from './model.ts'
export type {Lang, MergeReport, Annotation, UpstreamEntry} from './model.ts'
