# entity 定義モジュールの置き場所・読み込み方式・CON 規約（計画）

## 背景

client(browser) 対応（`docs/discuss/browser-js.md`、Phase 2 以降は `docs/plan/browser-js-roadmap.md`）に
向けてディレクトリ構成を確定する前提として、**entity 関数定義の (a) 置き場所、(b) 読み込み方式、
(c) CON 受け渡し規約**の 3 点を刷新する。

2026-12 の改訂で、次の 3 点を加えた（きっかけは移植用 entity `&yatt:defined(:x);` の導入、#17）。

- **(d) 組み込み entity と entmacro の置き場所**。
- **(e) 出力形式の一本化**（populator に統合、module は凍結）。
- **(f) build とオンデマンド生成の併存**。

### 前提（user 確定）

- **対象ランタイム**: 最終的には bun / node / gas(clasp2.5, 3) / Cloudflare Workers / browser worker の
  すべてで動かす。優先は **bun が第一、worker が第二、node が第三**。
- **Deno 固有の機能に頼らない**（`npm:` 指定、`data:text/typescript` の import など）。
- **build してコード生成する仕組みと、YATT::Lite 的なオンデマンド生成の両方を持つ**。どちらも必要な機能。
- **コンパイラを Cloudflare Workers で動かす必要はない**。browser の worker で動かす日は来うる
  （playground を提供するとき）。
- Cloudflare Workers は実行時のコード評価（`eval`、`new Function`）を許さない。worker では build 済みの
  コードを静的 import する以外にない。
- **gas-clasp の namespace 方式は、遠い将来に廃止する方向**。それまではグローバル `$yatt` のままで良い。

### 現状（＝置き換え対象）

1. **文字列処理による発見**: entity の発見は
   `core/codegen0/src/codegen0/{namespace,module}/list_entity_functions.ts` による
   **テキスト正規表現スキャン**。単一ファイル（`entityDefinitionsFile`、既定 `${rootDir}/root/_yatt.entity.ts`）を
   `readFileSync` して `export function NAME` を拾い `entFns = {name: true}` を作るだけ
   （`namespace/generate.ts:52-59`）。**関数の形（CON を取るか / async か）を一切保持しない**。
2. **一律 `.apply(CON, [args])` 呼び出し**: `widget/entity/generate.ts:62` が全 entity を無条件に
   `${entFnPrefix}.NAME.apply(CON, [args])` で呼ぶ（**唯一の呼び出し生成箇所**）。これは
   「`this` を使うか否かに関係なく一律に呼べる」から成立していた ＝ **`this: Connection` 規約の存在理由**。
   `find_entity`（`part-finder/find.ts`）も `entFns[name]` の**有無しか見ない**。
3. **`this: Connection` 規約**: entity は `param(this: $yatt.runtime.Connection, name)` のように
   CON を `this` で受け、本体は `this.request…` で参照。呼び出し側は `.apply(CON, [...])` で `this` を束ねる。
4. **`session.entFns` を埋めるのは namespace 方式だけ**。module では entity ロードがコメントアウトのまま
   （`module/generate.ts:44-49`）。populator では「誰かが予め埋めておく」前提で、
   `example/deno_serve/*/server.ts` が手で埋めている。
5. **共有 entity と target 専用 entity の混在**: `adapter/gas-clasp/runtime/_yatt.entity.ts` が実例。
   `param(this: Connection, name)`（共有可能）と `getUrl()`/`sheetNames()`/`getSSName()`
   （`ScriptApp`/`SpreadsheetApp` を使う **server(GAS)専用**、browser では動かない）が同居している。
6. **entmacro が無い**: 要素用の `session.macro`（`macro_if` / `macro_my` / `macro_foreach`）と config の
   `macro?` はあるが、entity 用の macro（YATT::Lite の `entmacro_*`）の仕組みは無い。
   組み込み entity（YATT::Lite の `Lite/Entities.pm` に当たるもの）も無い。
7. **オンデマンドのローダーが Deno 固有**: `populator/loader.ts` の `importTypescript` は、生成した
   TypeScript を `data:text/typescript;base64,…` の import で読み込んでいる。

### やりたいこと（user 確定）

1. **CON 規約の統一（`this: Connection` 廃止）**: entity は **第1 positional 引数 `CON: Connection` を
   明示したときのみ CON を渡す**規約に**全スタイル共通**で統一する。`this: Connection` 特殊引数は
   **廃止**。当初 gas-clasp 以外に適用予定だったこの方針を、**gas-clasp / namespace にも適用**する。
2. テキスト正規表現をやめ **公式 TypeScript コンパイラの `ts.createSourceFile()` による静的 AST 解析**に
   切り替え、各 export 関数の `EntFnMeta`（CON を取るか / async か / target）を得る。
3. **特定ディレクトリから `*.ts` を自動ロード**する仕組みにする。
4. **共有（server/browser 兼用）** と **厳格分離（混同不可）** の両ケースを扱う。
5. **組み込み entity と entmacro を持つ**。最初の 1 つは `defined`。
6. **同じ出力を build でもオンデマンドでも使う**。

## 確定した方向性（user 回答）

### A. CON 規約 = 統一（positional `CON`、`this:` 廃止）
- entity 関数が CON を必要とするなら **第1 positional 引数を `CON`（型は `Connection`、既定名。
  `connectionTypeName` で可変）** として宣言する。これは既に widget/action が CON を受け取る形
  （`implicitArgs` の先頭 `CON`）と**完全に一致**し、entity も「CON を先頭で受ける普通の関数」に揃う。
- `this: Connection`（および本体の `this.` 参照による CON アクセス）は**廃止**。
- **検出規則**: `takesCON = (第1 positional 引数の識別子 === 'CON')`。型注釈・本体の `this` 参照は見ない。

### B. 置き場所 = preset で両対応、scope はフォルダ単位
`core/codegen0/src/project/layout.ts` の既存 `endpoint`/`role-split` preset を再利用
（Phase 1 の client-entry 配置と一貫させ、両チームスタイルを温存）。
- **`endpoint`（svelte 風 `+` マーカー、co-located・フォルダ scope）**:
  ```
  public/
    index.yatt
    +entity.ts          # 共有（server/browser 兼用）
    +entity.server.ts   # server 専用
    +entity.client.ts   # browser 専用
  ```
- **`role-split`（専用ディレクトリ、プロジェクト全体ライブラリ）**:
  ```
  public/ index.yatt
  entities/             # 直下 = 共有
    server/  ...        # server 専用
    client/  ...        # browser 専用
  ```
  配下の `*.ts` を再帰的に自動ロードし、root(サブdir) で target をタグ付け。

**scope の規則**（YATT::Lite の `.htyattrc.pl` に合わせる）:
- **フォルダの上下は継承を作らない**。あるフォルダの `+entity.ts` は、そのフォルダのテンプレートから
  だけ見える。サブフォルダには自動では伝わらない。
- **継承は明示したときだけ**。YATT::Lite では `.htyattconfig.xhf` の `base` で設定する
  （自動で親になるのは `@ytmpl` だけ）。yatt-js ではテンプレートの `<!yatt:base>` 宣言
  （`declaration/base.ts`、`template.base`）をたどる。
- **同名の entity が別フォルダにあっても混ざらない**（E の「`$yatt` をフォルダごとに組む」で保証する）。

**名前の解決順**:
1. entmacro（G）
2. テンプレート内 entity（`<!yatt:entity>`）
3. そのフォルダの entity
4. `base` で明示した先の entity（宣言順）
5. プロジェクト全体の entity（`role-split` の `entities/`）
6. 組み込み entity（H）

1 を最初に見るのは YATT::Lite と同じ（`CGen/Perl.pm` は `entmacro_*` を `find_entity` より前に見る）。
5 と 6 が、YATT::Lite で `@ytmpl` が自動的に親になるのに当たる。

### C. 越境参照はコンパイルエラー
server 専用 entity を browser(`js:`)文脈から（およびその逆）参照したら codegen 時に hard error。
共有 entity は両 target から可視。

### D. 出力形式 = populator に統合、module は凍結
- **テンプレートの出力は populator 形式の 1 つにする**。build でもオンデマンドでも同じ出力を使う。
- **module 方式は凍結**。新しい機能（entity の読み込み、scope、entmacro の検証）は入れない。
  Cloudflare Workers で populator が動くのを確かめてから、消すかどうかを決める。
- **namespace 方式（gas-clasp）は現状維持**。単一ファイル（`entityDefinitionsFile`）と
  グローバルの `$yatt` のまま。フォルダ scope と target は入れない。A と G、H は適用する。

populator に統合できる根拠: 出力は `export function populate($yatt) { … return $this }` という、
**import を 1 つも持たない自己完結のモジュール**である（`populator/generate.ts`）。実行時のコード評価が
要るのは、それを読み込む `loader.ts` の `importTypescript` だけ。build 時にファイルへ書き出して
静的 import すれば、Cloudflare Workers の制限に当たらない。

### E. 実行時の置き場所 = `$yatt` で渡す。フォルダごとに組む
- 生成コードは entity を **`$yatt` 経由**で呼ぶ（`entFnPrefix()` の仕組みのまま）。テンプレートの出力は
  entity モジュールを import しない。
- **`$yatt` はフォルダごとに組む**。B の解決順 3〜6 は、そのフォルダ用のオブジェクトに解決済みの
  関数を入れておく。生成コード側は平らな参照のままで済む。
- 組み立てる役は方式で違う。材料はどちらも同じ `EntFnMeta.sourceFile`。

| 段階 | build（bun、worker、node） | オンデマンド（bun、node） | playground（browser worker） |
|---|---|---|---|
| entity の発見 | fs 走査 | fs 走査（更新時刻で再読込） | エディタ上のソース |
| 解析 | 共通 | 共通 | 共通 |
| codegen | populator | populator | populator |
| `populate` の入手 | 登録モジュールが静的 import | ローダーが評価 | ローダーが評価 |
| entity の束ね | 登録モジュールが `sourceFile` を静的 import | ホストが `import(sourceFile)` | ホストが変換して評価 |

- **登録モジュール**（build が生成する 1 ファイル）: 各テンプレートの populator 出力と、参照されている
  entity の `sourceFile` を静的 import し、フォルダごとの `$yatt` を組んで `populate($yatt)` を呼ぶ。
  import するのはコンパイラが参照を確認した entity だけにする（使わない entity をバンドルに入れない）。
- Cloudflare Workers は build 方式だけを使う。

### F. コンパイル時の置き場所 = `entFns` は素のデータ。埋める役はローダー
- コア（codegen）は **`entFns: {[name]: EntFnMeta}` という素のデータだけ**を受け取る。fs にも
  `typescript` にも依存しない。「誰かが埋めておく」を正式な境界にする。
- **表はフォルダごと**。`find_entity` は既にテンプレートを引数に取っているので、テンプレートの
  フォルダから表を選ぶ。
- ローダーは 2 つに割る。
  - **解析**: ソース文字列 → `EntFnMeta`。fs に触れない。browser の worker でも動く。
  - **発見**: preset に従って fs を走査する。bun/node 専用。
- コンパイラが entity モジュールを `import()` して調べる方式は採らない（下の「設計の核」）。
- 表を持たずに未知の名前をそのまま出す方式も採らない（`takesCON` と越境エラーが決められない。
  「No such entity」がテンプレートの行番号で出なくなる）。

### G. entmacro = 組み込みだけ。コンパイラ側に置く
- `session.entmacro`（キーは `entmacro_${name}`）を、要素用の `session.macro` と同じ形で持つ。
  コンパイル時にだけ呼ばれ、式のコードを返す。**実行時の置き場所は要らない**。
- 展開結果は式なので、target は常に共有として扱える。全ランタイムで同じ出力になる。
- **呼び出しの形（`&yatt:NAME(...);`）のときだけ引く**。変数や entity 関数より先に見る（YATT::Lite と同じ）。
- **引数は評価前のノードのまま渡す**（`CGenEntMacro`、`codegen0/macro.ts`）。`if` のように、引数ごとに
  生成の仕方を変えたいものがあるため。式にするには `generate_entlist` を使う。
- **利用者への公開は後回し**。公開するときは config の `entmacro?`（既にある `macro?` と同じ口）にする。
  codegen の内部 API（`ctx`、`scope`、ノード型）を見せることになるので、API が落ち着いてからにする。
- **`+entmacro.ts` のようなファイル規約での自動ロードはしない**。コンパイラがプロジェクトのファイルを
  `import()` することになり、F で避けた問題を持ち込む。

### H. 組み込み entity = entmacro か、ランタイムの関数
- **線引き**: 引数だけで決まり、式 1 つに展開できるものは entmacro。それ以外は関数。
  - entmacro: `defined`、`coalesce`、`lexpand`（実装済み）。候補: `not`、`and`、`or`、`if`、`ifeq`
  - 関数: `val`、`concat`、`default`、`join`、`format`、`url_encode`、`alternative`、`breakpoint`
    （実装済み）。候補: `param`、`strftime` など
  - **`default` は関数**。「未定義でも空文字列でもない最初の値」なので、式 1 つに書くと各引数を
    2 回評価することになる。`coalesce` は `((x) ?? (y) ?? '')` と書けるので entmacro。
  - **`lexpand` は entmacro**（YATT::Lite でも entmacro）。list を引数の並びに展開するもので、
    `...((x) ?? [])` を出す。値を返す式ではないので、引数や配列の要素の位置でだけ使える。
- **関数の組み込み entity の置き場所**: `core/codegen0/src/yatt/entities.ts`（`runtime.ts` の隣）。
  import を書かない自己完結のファイルにする。gas-clasp へは、`runtime.ts` と同じく namespace に
  包んでコピーする（`adapter/gas-clasp/build.ts`、`$yatt` の直下に入る）。
- **コンパイラ側の表**: `core/codegen0/src/declaration/builtin_entfns.ts` の `builtinEntFns`。
  `EntFnMeta` は `target: 'shared'`、`sourceFile` が上のモジュール。今は手書きで、本体と揃って
  いることをテストで確かめている（`test/entity.test.ts`）。ステップ 3 のローダーができたら導出する。
- **呼び出し**: プロジェクトの entity と同じ表・同じ置き場所（`$yatt` の直下）に、解決順の最後と
  して入れる。生成コードは `$yatt.NAME(...)` の 1 通り。同じ名前のプロジェクト entity が勝つ。
  ホストは `$yatt` を組むときに `...entities` を入れる（`src/yatt.ts` が `entities` を export する）。
- **js の予約語と同じ名前の entity**（`default` など）は、関数名の末尾に `_` を付ける
  （`entFnJsName`）。プロジェクトの entity にも同じ規則が当てはまる。
- **追加は必要になった順に 1 つずつ**（共有 xhf の item が使うもの、実プロジェクトが使うもの）。
- **`defined` の展開**: `&yatt:defined(:x);` → `((x != null) ? 1 : 0)`。
  YATT::Lite の `entity_defined`（`defined $val ? 1 : 0`）と出力が揃う。条件式でもそのまま使える
  （`!0` は真、`!1` は偽）。

## 設計の核: 置き場所(=target) と静的 AST ローダーは一体

置き場所は entity の **target** を決める。ローダーは各モジュールを **`ts.createSourceFile()` で
静的にパース**（**実行しない**）し、各 export 関数を AST から解析して **target タグ付きで拡張 `entFns`
に登録**する。この metadata が (a) 共有/分離の**強制**、(b) **呼び出し形の決定**（`takesCON` で
CON を渡すか、`isAsync` で `await` するか）、(c) **実行時の束ね**（`sourceFile` を import する）を
可能にする。マーカー方式 / 専用dir方式は**発見方法だけが違い**、ローダーと metadata は共通。

### なぜ `ts.createSourceFile()` か
- **実行しない**ので、browser 専用モジュール（top-level で DOM グローバル参照・browser 専用 import が
  あっても）を**安全に解析できる**。＝「browser 用モジュールは server 側で `import()` 出来ない」問題を回避。
- **文字列だけで動く**ので、playground（browser worker）でも同じ解析が使える。
- **新規依存ゼロ**。`typescript` は既に依存（`core/codegen0/package.json`）で、`utils/compileTs.ts`
  で既に `ts.createSourceFile()` を使用済み。型チェッカ（`createProgram`）不使用の**パースのみ**なので高速。
- `export const NAME = (CON, …) => {}` の arrow/const 形式も統一的に拾える。

### `entFns` metadata 拡張
- 現: `entFns: {[k: string]: any}`（`core/codegen0/src/declaration/context.ts`、値は `true`）。
- 新: `entFns: {[k: string]: EntFnMeta}`、
  `EntFnMeta = { target: 'shared'|'server'|'client', takesCON: boolean, isAsync: boolean, sourceFile: string }`。
- 表はフォルダごとに持つ（F）。

## 実装ステップ

依存の少ない順。1 は置き場所の決定に依存しないので先に出せる。

### 1. entmacro の仕組みと `defined`（#17）
- `session.entmacro` を追加する（`codegen0/macro.ts` に型、`codegen0/macro/index.ts` に組み込みの辞書）。
- `widget/entity/generate.ts` で、entity 名を `find_entity` より前に `session.entmacro` で引く。
  あれば引数のノードを渡して展開結果の式を出す。
- `entmacro_defined` を実装する。展開は `((x != null) ? 1 : 0)`。
- `test/spec_xhf/2-if.xhf` の `&yatt:defined` を使う 6 item から `TODO[js]` が外れる
  （`spec_xhf_sync.ts annotate --fix`）。

### 2. `EntFnMeta` と呼び出し形の統一（全スタイル、`widget/entity/generate.ts`）

**実装済み**（下の項目のうち、gas-clasp の entity 定義ファイルの扱いだけが暫定）。

- 暫定: namespace 方式の `list_entity_functions`（正規表現）は引数の形が分からないので、見つけた
  関数に `thisCON: true` を付け、従来どおり `NAME.apply(CON, [...])` で呼ぶ。ステップ 5 で
  ローダーに差し替え、ステップ 9 で定義ファイルを移行したら、`thisCON` を消す。
- template-local entity（`<!yatt:entity>`）は、宣言も呼び出しも CON を第 1 引数にした。
- entity の引数に書く `[a,b]`（配列）と `{k,v}`（辞書）も、ここで実装した。

唯一の生成箇所を **metadata 駆動の positional CON** に差し替える:
- `.apply(CON, [args])` を廃止し、
  - `takesCON` → `NAME(CON, ...args)`（引数無しなら `NAME(CON)`）
  - `!takesCON` → `NAME(...args)`
- `isAsync` の entity は呼び出しに `await` を付す（server 現状は非 async 前提のため当面は no-op、
  browser/`js:` Phase 2 で本格化）。
- `$this.`（template-local entity、`entitySpec.template === ctx.template` かつ `ctx.hasThis`）/
  `entFnPrefix().` の前置ロジックはそのまま。**注意: この `hasThis`/`$this` は「ハンドラオブジェクト
  `$this`」であって CON とは無関係**。今回の `this: Connection`(=CON) 廃止とは別物なので触らない。
- `find_entity`（`part-finder/find.ts`）: `entFns[name]` の **`EntFnMeta` を返す**ように拡張。
  template-local entity（`partMap.entity`）の metadata は宣言から導出（既定 `takesCON: true`）。
- **越境チェック（コンパイルエラー）**: 現行 codegen target（server）から `target:'client'` の entity を
  参照したら `ctx.token_error`。共有は許可。
  （browser→server の逆方向は Phase 2 の `js:` 実装時に有効化。）

### 3. ローダー: 解析（新規）
- `core/codegen0/src/codegen0/entity/load-entity-fns.ts`（実行ビット付き CLI）。
  - 中心は **ソース文字列と target を受け取り `{name: EntFnMeta}` を返す関数**（fs に触れない）。
  - `ts.createSourceFile(file, src, ScriptTarget.Latest, false)` で top-level statement を走査:
    - `ts.isFunctionDeclaration` + `export` 修飾 + `name` あり → entity。
    - `ts.isVariableStatement` + `export` + 初期化子が arrow/function → entity（const 形式）。
  - 各 entity から:
    - `isAsync = modifiers に AsyncKeyword`
    - `takesCON = (parameters[0]?.name.getText() === 'CON')`
    - `name`, `sourceFile`, `target`（置き場所から）
  - **regex 版 `list_entity_functions.ts`（namespace/module 双方）は撤去**。
- CLI: `load-entity-fns.ts <entity.ts>...` で metadata マップを JSON 出力（目視確認用）。

### 4. ローダー: 発見（discovery）を preset で
- `core/codegen0/src/project/layout.ts` + `config.ts` に entity 用フィールドを追加:
  - `entityMarker?: string`（既定 `"+entity"`。マーカー方式。target は infix `.server`/`.client`、無印=共有）
  - `entityDirs?: string[]`（ディレクトリ方式。既定 `["entities/"]`。`server/`・`client/` サブdir=target 別、
    直下=共有）
  - 既存 `applyProjectStyle` / `extractProjectStyle` の prefix 合成・trailing-slash 正規化に合わせる。
- preset を更新:
  - `"endpoint"`: `entityMarker: "+entity"`（co-located・フォルダ scope）。
  - `"role-split"`: `entityDirs: ["entities/"]`（プロジェクト全体ライブラリ）。
- 走査の結果を**フォルダごとの `entFns`** にまとめる（B の解決順 3〜6 を、表を作る時点で解決する）。
- スキャンは既存 client-entry 発見（`adapter/gas-clasp/build.ts` の glob、
  `core/codegen0/example/deno_serve/01_client/server.ts` の `readdirSync(recursive)`）と同型のヘルパで実装。
  マーカー方式はフォルダ単位、dir 方式は再帰。

### 5. codegen 配線（populator / namespace）
- `codegen0/populator/generate.ts`: 新ローダーの結果を `session.entFns` に入れる。テンプレートの
  フォルダから表を選ぶ。
- `codegen0/namespace/generate.ts`: **regex → 新ローダー（解析）に差し替え**（`takesCON`/`isAsync` を得るため）。
  - 単一ファイル（`entityDefinitionsFile`）発見のまま。**自動ディレクトリロード・フォルダ scope・
    client target は適用しない**（target は `'server'` 固定扱い）。
  - 呼び出し形は positional CON に統一される
    （＝gas-clasp の生成 `.apply(CON,[…])` → `NAME(CON,…)`/`NAME(…)` に変化）。
- `codegen0/module/generate.ts`: **触らない**（凍結、D）。

### 6. 組み込み entity 関数のモジュール

**実装済み**（置き場所と呼び出しは H を参照）。フォルダごとの表はまだ無いので、今は 1 つの表
（`session.entFns`）に既定で入れている。

- ランタイム側に、関数の組み込み entity を置くモジュールを作る。
- その `EntFnMeta`（`target: 'shared'`）を、どのフォルダの表にも解決順の最後として入れる。
- 残り: `render`、`HTML` と `special_entities`、`dump`、`template`、`query_string`、
  `append_params` など（`test/spec_xhf/4-ent.xhf` の `TODO[js]`）。

### 7. build 用の登録モジュール生成
- build コマンドが、テンプレートごとの populator 出力をファイルに書き、登録モジュールを 1 つ生成する（E）。
- **bun で動かし、次に Cloudflare Workers で確かめる**。ここで D の「module を消すか」を判断する。

### 8. オンデマンドのローダーを Deno 非依存にする
- `populator/loader.ts` の `importTypescript`（`data:text/typescript`）をやめる。型注釈なしの JS を出して
  評価する形にする（出力側には型注釈の有無を切り替える仕組みが既にある）。
- ホスト側で、`EntFnMeta.sourceFile` を `import()` してフォルダごとの `$yatt` を組む。
- どの評価方法が使えるかは調べた（下の「オンデマンドの評価方法の調査」）。方針は未確定。

### 9. 既存 entity 定義の移行（`this: Connection` → `CON: Connection`）
規約統一に伴い、リポジトリ内の entity 関数を機械的に書き換える（**2 の検証に必要**）。
`this:` を第1引数に持つ **entity 関数のみ** が対象。**`Connection` 自身のメソッド定義
（`append(this: Connection, str)` 等）は本当の `this` なので対象外**。
- スコープ内（gas-clasp、検証に使用）:
  - `adapter/gas-clasp/runtime/_yatt.entity.ts`: `param(this: $yatt.runtime.Connection, name)` →
    `param(CON: $yatt.runtime.Connection, name)`、本体 `this.request` → `CON.request`。
    `getUrl`/`sheetNames`/`getSSName` は CON 不要のまま（`takesCON:false`）。
  - `adapter/gas-clasp/example/basic/root/.htyattrc.ts`: `param(this: yatt.Connection, name)` → `CON:`。
- 別課題として追随（express adapter 修復とセット。現状 express の build は bit-rot 中）:
  - `adapter/express/example/{basic,basic2,basic3}/…/.htyattrc.ts` の
    `export function param/query/req(this: Connection, …)` → `CON:`。
    同ファイルの `append`/`appendUntrusted`（Connection メソッド）は**変更しない**。

### 10. tsconfig 分割の位置づけ（設計メモ、必要なら生成）
- マーカー/dir とも、共有+server（DOM 抜き）／共有+client（DOM 有り）の 2 tsconfig を対象化できる。
  Phase 1 の `_yatt.client.tsconfig.json`（write-if-missing）と同方針。配管優先、生成は最小限。

### 11. browser target は Phase 2 に接続
- `target:'client'` entity の**タグ付け・可視性・越境エラー**は入れるが、実際に browser 用コードを
  emit するのは Phase 2（`js:` namespace codegen、buffer-CON IIFE。`docs/plan/browser-js-roadmap.md`）。
  その足場を server 側で先に通す。

## 未決

- **`populate($yatt)` に渡す `$yatt` の具体的な形**。フォルダごとの entity 群に加えて、全体で共有する
  `runtime` と、他フォルダのテンプレートを引くための `<folder>$` の入れ物（今の `$yatt.public$`）が
  要る。フォルダ用オブジェクトにどう同居させるか。
- **`base` の単位**。yatt-js の `<!yatt:base>` はテンプレートごとの宣言。YATT::Lite の
  `.htyattconfig.xhf` の `base` はフォルダごと。フォルダ単位の設定を持つかどうか。
- **オンデマンドの評価方法**（ステップ 8）。何が使えるかは調べた（下の節）。どれを既定にするかが未決。

## 暫定のままになっている点

決まってはいるが、実装が暫定のもの。

- **gas-clasp の entity 定義ファイル**（ステップ 5、9）。正規表現で関数名を拾う仕組みが残っていて、
  拾った関数は従来どおり `.apply(CON, [...])` で呼ぶ（`EntFnMeta.thisCON`）。ローダー（ステップ 3）に
  差し替え、定義ファイルを `CON` 第 1 引数に書き直したら、`thisCON` を消す。
- **組み込み entity の表が手書き**。本体（`src/yatt/entities.ts`）と表
  （`src/declaration/builtin_entfns.ts`）を別々に書いている。揃っていることはテストで確かめている
  （`test/entity.test.ts`）。ローダーができたら、本体から導出する。
- **他のテンプレートで定義された entity は呼べない**。`<!yatt:entity>` は、同じテンプレートの中からしか
  呼べない（他のテンプレートのものは未実装のエラーになる、`widget/entity/generate.ts`）。
  base のテンプレートや、同じフォルダの他のテンプレートの entity をどう見せるかは、フォルダごとの表
  （ステップ 4）と一緒に決める。
- **`$yatt` の直下に entity 関数と `runtime` が同居している**。`runtime` という名前の entity を定義すると
  衝突する（フォルダの入れ物は、名前の末尾の `$` で区別できる）。未決の「`$yatt` の形」で扱う。

## オンデマンドの評価方法の調査（2026-12-13）

生成コード（populator）を、実行時に読み込む方法を試した。使ったのは deno 2.9.8、bun 1.3.14、
node 24.11.0、Chrome と Firefox の headless（module worker の中）。

### どの方法がどこで動くか

| 方法 | deno | bun | node | browser の worker | browser の worker（CSP に `'unsafe-eval'` 無し） |
|---|---|---|---|---|---|
| `import('data:text/typescript;…')`（今の方法） | ○ | ○ | × | × | × |
| `import('data:text/javascript;…')` | ○ | ○ | ○ | ○ | ×（`data:` を許可していない場合） |
| `import(blob の URL)` | ○ | ○ | × | ○ | ○（`script-src` に `blob:` が有る場合） |
| `new Function(…)` / 間接 `eval` | ○ | ○ | ○ | ○ | × |
| `node:vm` の `runInThisContext` | ○ | ○ | ○ | — | — |

- 今の方法は、TypeScript をそのまま読める deno と bun でしか動かない。node と browser は
  `text/typescript` を受け付けない。
- **全部で動く方法は無い**。CSP が厳しい browser では `blob:` の import だけが動き、node では
  `blob:` の import が動かない。
- CSP を付けた場合は Chrome だけで試した。Firefox は CSP 無しでだけ試した。
- Cloudflare Workers は試していない（build 方式だけを使う前提なので、対象外）。

### 型注釈なしの出力は、まだ js として読めない

`finalize_codefragment` の `ts: false` で型注釈を落とせるが、populator の出力には、落ちない
TypeScript の構文が 2 つ残っている（`ts: false` にして全 spec を流すと、ほぼ全部が構文エラーになる）。

- `render_ (this, CON, {…})` の **`this` 引数**。型注釈ではなく引数そのものが TypeScript の構文。
- widget 呼び出しの body に渡す関数の **`(CON: Connection, {}): void =>`**。`typeAnnotation` で
  包まれていない。

bun は `data:text/javascript` でも TypeScript の構文を受け付けた（上の 2 つが残った出力でも、
spec が通った）。なので bun のテストが通っていても、出力が js として正しい証拠にはならない。

### 読み込み直したときに残るメモリ

同じテンプレート（生成コードは約 5KB）を作り直して読み込むことを繰り返し、GC の後に残る量を測った。

| 方法 | node、3000 回 | node、9000 回 | 1 回の読み込み時間 |
|---|---|---|---|
| `import('data:…')` | +58 MB | +173 MB | 約 0.5 ms（deno は 8 ms 前後で、回数が増えると遅くなる） |
| `new Function` | +0.3 MB | — | 約 0.06 ms |

- `import()` で読んだモジュールは、URL ごとにランタイムが持ち続けるので解放されない（node では
  1 回あたり約 19KB）。テンプレートを書き換えるたびに読み込み直す使い方では、増え続ける。
- `new Function` で作った関数は、参照が無くなれば解放される。読み込みも 1 桁速い。
- deno では `new Function` でも +17 MB（3000 回）残った。`data:` は +38 MB、`blob:` は +21 MB。
  node ほどはっきりした差ではない。`blob:` を node で測ることはできない（動かないため）。

### 試していないこと

- エラーが起きたときの stack trace の読みやすさ（`//# sourceURL=` や source map が各方法で効くか）。
- 生成コードが `await` を使う場合（`new Function` では async 関数として作る必要が有る）。
- bun と node での `blob:` / `new Function` を、テスト全体（xhftest）に通すこと。上の表は、手書きの
  小さな生成コード 1 つで試した結果。

### 案

1. **出力を js にする**。残っている 2 つの TypeScript の構文を直し、オンデマンドでは型注釈なしで出す。
   これはどの評価方法を選んでも必要。
2. **既定の評価は `new Function`**。deno、bun、node、CSP の無い browser で動き、読み込み直しても
   メモリが残らない。populator の出力は import を持たないので、`export` を外すだけで関数の本体に
   できる。
3. **評価の入り口を差し替えられるようにする**（`LoaderSession` に、生成コードを受け取って
   `populate` を返す関数を渡す）。CSP が厳しい場所に playground を置くときは、`blob:` の import を
   渡す。
4. `data:text/typescript` の import は、やめる。

## 検証（実行可能 CLI 活用）

- **ステップ 1**: `test/spec_xhf/2-if.xhf` の `&yatt:defined` の 6 item が通ること
  （`src/spec_xhf_sync.ts annotate --fix 2-if.xhf` で `TODO[js]` が外れる）。
- `load-entity-fns.ts <entity.ts> ...` を直接実行し、`{name:{target,takesCON,isAsync}}` を目視確認。
  - サンプル: `getUrl`（server, no-CON, sync）/ `param(CON,name)`（CON 有り）/ `coalesce(a,b)`（shared, no-CON）。
- `populator/generate.ts` / `namespace/generate.ts` を、entity を持つテンプレフォルダに
  対し直接実行し、`&yatt:foo;` が新ローダー経由で解決され、**呼び出し形が `.apply(CON,[…])` から
  positional（`NAME(CON,…)` / `NAME(…)`）に変わっている**ことを確認。
- **scope の負テスト**: 別フォルダの `+entity.ts` にしかない entity を参照 → `No such entity`。
  同名の entity を 2 つのフォルダに置き、それぞれのテンプレートが自分のフォルダのものを呼ぶこと。
- **越境エラーの負テスト**: server 文脈から `target:'client'` entity を参照 → コンパイルエラーになること。
- `populator/runner.ts` で実レンダリングし、共有 entity（`param(CON,…)`）が動くことを確認。
- **ステップ 7**: 登録モジュールを bun で動かす。次に Cloudflare Workers（ローカル実行）で動かす。
- **回帰の期待差分**: 従来 `.apply(CON, [a])` を含む出力は `NAME(CON, a)`（または `NAME(a)`）へ変化する。
  namespace 出力も**この呼び出し形だけ変化**する（それ以外は不変）。スナップショットがあれば更新。
- 回帰: 各パッケージ `deno test -RE`（`core/codegen0`, `core/lrxml`, `util/xhf`, `util/xhfsync`）と、
  ルートの `bun test`。

## スコープ外 / 継続

- `js:` browser widget codegen 本体（Phase 2）と評価タイミング境界（Phase 3）。→ `browser-js-roadmap.md`。
- 実プロジェクト（uktool2 等）の適用・書き換えは user 側。yatt-js は配管と検証まで。
- express adapter 修復（別課題）。express example の `this:`→`CON:` 移行はこの修復とセットで行う。
- 開発用コマンド（実行ビット付き `*.ts` の shebang、`deno test`）の Deno からの移行。
- entmacro の利用者への公開（config の `entmacro?`）。
- module 方式の削除（ステップ 7 の結果を見て判断）。
- gas-clasp の namespace 方式の廃止（遠い将来）。
