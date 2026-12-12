# 実行ビット付き `*.ts` は単体コマンドとして直接試せる

このリポジトリの多くの `*.ts` モジュールは、実行ビット（`u+x`）が立っていて
`#!/usr/bin/env -S deno run ...` の shebang と `if (import.meta.main) { ... }`
ブロックを持つ。**ライブラリであると同時に CLI でもある**ので、動作確認・デバッグの際は
専用のテストを書く前に、まず該当モジュールを直接実行して出力を目視できる。

## 実行方法

```sh
# shebang 経由（実行ビットが立っているので直接）
./core/codegen0/src/codegen0/namespace/generate.ts <template-file>

# もしくは deno run で明示（権限フラグは shebang と同じ -RE 等）
deno run -RE core/codegen0/src/codegen0/namespace/generate.ts <template-file>
```

## 実行可能モジュールの探し方

```sh
find . -name '*.ts' -perm -u+x -not -path '*/node_modules/*'
```

## 動作確認でよく使う入口（例）

| モジュール | 用途 | 引数の例 |
|---|---|---|
| `core/codegen0/src/codegen0/namespace/generate.ts` | namespace スタイル生成 | テンプレファイル |
| `core/codegen0/src/codegen0/module/generate.ts` | module スタイル生成 | テンプレファイル |
| `core/codegen0/src/codegen0/populator/generate.ts` | populator スタイル生成 | テンプレファイル |
| `core/codegen0/src/codegen0/populator/runner.ts` | populator を生成し実行 | テンプレファイル |
| `core/codegen0/src/client/bundle.ts` | client(browser) TS の transpile/bundle（esbuild） | `[--outDir=DIR] [--format=iife\|esm] <entry.ts>...` |
| `core/codegen0/src/xhftest.ts` | `.xhf` spec を流す | `test/spec_xhf/*.xhf` |
| `core/codegen0/src/spec_xhf_sync.ts` | `.xhf` spec を YATT::Lite の正本と同期する | `status` / `import` / `merge` / `annotate`（後述） |
| `util/xhf/src/source.ts` | `.xhf` を原文のまま item とフィールドに分ける | `.xhf` ファイル |
| `adapter/gas-clasp/build.ts` | gas-clasp 一括ビルド | （`./pages` を走査） |
| `adapter/gas-clasp/migrate.ts` | gas-clasp 命名規約 migration | `[--dry-run] [root...]` |
| `core/lrxml/src/template/{parse,tokenize}.ts` | テンプレの parse / tokenize 確認 | テンプレファイル |

サンプルのテンプレートは `core/codegen0/test/`（例: `test/input/ex1/public/subgroup1/index.ytjs`、
`test/find_widget.d/`）や `core/codegen0/example/` 配下にある。

## 正式なテストスイート

回帰確認は単体実行に加えて Deno のテストランナーを使う:

```sh
cd core/codegen0 && deno test -RE     # 同様に core/lrxml, util/xhf でも
```

### `.xhf` spec の失敗を調べる

`test/spec_xhf.test.ts` のテスト名は `1-basic.xhf:456 [f30] タイトル` の形式で、
`.xhf` 内の位置と、エラーメッセージに出るテンプレート名（`f30.yatt`）の両方を示す。

```sh
cd core/codegen0
deno test -RE test/spec_xhf.test.ts                                   # 全件。ERRORS の直前にカバー率と原因別の集計
DEBUG_CGEN=1 deno test -RE --filter 'xhf:456 ' test/spec_xhf.test.ts  # 1件を詳しく（末尾の空白は :4567 等の除外用）
deno test -RE test/spec_xhf.test.ts -- path/to/other.xhf              # 別の .xhf を指定
```

| `DEBUG_CGEN` | 出力 |
|---|---|
| `0`（既定） | 失敗の位置・メッセージ・スタック |
| `1` | 上記に加え、失敗した item の `IN` と行番号付き生成コードをエラーに添付 |
| `2` | 全 item の生成コードを実行中に出力（従来の動作） |

コード生成の途中で失敗した item には生成コードがないので、`(none: ...)` と表示される。

`ctx.NIMPL()` は `NimplError` を投げ、テスト出力では `NIMPL: 関数名 (ファイル:行)` と
表示される（スタックは `DEBUG_CGEN=2` のときのみ）。

カバー率は `passed / (passed + 失敗 + TODO + SKIP)` で、集計の先頭行に出る。
NIMPL によるコンパイル失敗の後続 item も、同じ NIMPL の件数に含める。

### `.xhf` の言語別指定（`FIELD[lang]`、`ONLY`、`TODO`）

`.xhf` は YATT::Lite（Perl）と共有する仕様テストなので、言語ごとの違いは
YATT::Lite GH-312 の規則で書く（詳細は `YATT::Lite::Test::XHFTest` の POD。
js 側の実装は `src/xhftest_lang.ts`）。js のテストは言語 `js` として解決される。

- `OUT[js]:` などは、js でだけ添字なしの `OUT:` を上書きする。添字を付けられるのは
  item の `OUT ERROR ERROR_BODY SKIP TODO PERL_MINVER REQUIRE` とヘッダの `YATT_CONFIG YATT_RC`。
  `OUT`/`ERROR`/`ERROR_BODY` はまとめて解決する（`ERROR[js]:` があれば、js では添字なしの `OUT:` も無視）。
- `ONLY: perl` の item は js では SKIP。ただし `IN` のファイルは定義されるので、`f%d.yatt` の連番は全言語で同じ。
- `SKIP[js]: 理由` は「js では対応しない」、`TODO[js]: 理由` は「未実装」。
  TODO の item は実行するが、失敗してもテストは落ちず、集計の `TODO:` に原因別に出る。
  通ってしまったら `TODO passed` と出るので、TODO を外す。
- 未知の言語・添字を付けられないフィールドへの添字・重複フィールド（`TAG`、`REQUIRE` 以外）・
  未知のフィールド（旧 `OUT_JS` など）は、ファイル名と行番号付きのエラーになる。

### YATT::Lite との同期

YATT::Lite の `t/xhf/lite/*.xhf` を正本とし、`test/spec_xhf/` の写しとの関係は次のとおり。

- 写し = 正本 + js の進捗を表す行（`TODO[js]:`、`SKIP[js]:`）。それ以外の差
  （`ONLY`、`OUT[js]`、`ERROR[js]`、item の追加など、恒久的な差）は正本に入れてもらう。
- どの版の正本と同期したかを `test/spec_xhf/UPSTREAM` に1ファイル1行で記録する
  （ファイル名、yatt_lite のコミット、そのコミットでの blob）。

同期は `core/codegen0/src/spec_xhf_sync.ts` で行う。YATT::Lite の clone の場所は
`--upstream=DIR` か環境変数 `YATT_LITE_DIR` で渡す。

```sh
cd core/codegen0
export YATT_LITE_DIR=~/src/yatt_lite       # YATT::Lite の clone

./src/spec_xhf_sync.ts status                    # 写しが基準と食い違っていないか
./src/spec_xhf_sync.ts status --ref=origin/dev   # さらに、そのコミットに新しい版があるか
./src/spec_xhf_sync.ts import origin/dev 3-my.xhf     # 新しいファイルを取り込む
./src/spec_xhf_sync.ts merge origin/dev [FILE...]     # 正本の更新を取り込む
./src/spec_xhf_sync.ts annotate [--fix] 3-my.xhf      # 失敗する item に TODO[js] を付ける
```

- `status` は、写しから js の進捗のフィールドを除いたものが `UPSTREAM` の blob と同じかを調べる。
  違っていれば終了コード 1。
- `import` は正本をそのまま置き、`UPSTREAM` に1行足す。
- `merge` は item 単位で取り込む。新しい正本をそのまま採り、進捗のフィールドを同じ item に
  付け直して、`UPSTREAM` を更新する。行単位のマージではないので、`TODO[js]` の隣の行が
  正本で変わっても衝突しない。
  - 正本で中身が変わった item は TITLE で対応を取り、「Changed in upstream」に出す。
    付け直した `TODO[js]`/`SKIP[js]` が今も正しいかを確かめる。
  - 正本から消えた item の進捗のフィールドは捨て、「Gone from upstream」に出す。
  - 写しに進捗のフィールド以外の差があると、取り込まずに止まる。その差は先に正本に入れてもらう。
- `annotate` はテストを流し、`TODO[js]` なしで失敗した item に `TODO[js]: <理由>` を足す。
  理由は失敗の内容から機械的に作った1行なので、人が書き直す。
  要らなくなった `TODO[js]` は一覧に出し、`--fix` を付けたときだけ消す。要らなくなったとは、
  その item が成功するようになったか、`ONLY` で js の対象外になった場合を指す
  （`SKIP[js]` の item の `TODO[js]` は残す）。
  `import` や `merge` の後に流す。
  - プロセスごと落ちる item（メモリを使い果たす等）には付けられない。
    その item には手で `SKIP[js]` を付けてから流し直す。

同期の仕組みそのもの（進捗のフィールドの付け外し、item 単位のマージ、`UPSTREAM` の読み書き、
サブコマンドの処理）は `util/xhfsync`（`@yatt/xhfsync`）にある。こちらは単体のコマンドを持たない。
`spec_xhf_sync.ts` は、`test/spec_xhf` の場所、言語名 `js`、テストを流す関数を渡して
それを呼ぶ入口である。

逆に js 側で恒久的な差を足したいときは、`TODO[js]`/`SKIP[js]` を除いたものを
YATT::Lite に取り込んでもらい、マージ後に `merge` で取り込む。

> 補足: ジェネレータを `.xhf` に対して直接 `xhftest.ts` で流すと、未実装機能を含む item
> （例: 一部の `<yatt:body/>`）でエラーになることがある。網羅的な合否は `deno test` を正とする。
