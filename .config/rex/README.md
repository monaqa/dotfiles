# Rex for Mac

WezTerm の設定（[`.config/wezterm`](../wezterm)）から、macOS 版 Rex 1.0.1 に移した設定です。キーバインドとカスタムアクションは [`init.lua`](init.lua)、端末配色は Ghostty テーマ形式の [`colorimetry`](colorimetry) で管理します。フォント・透過・シェルなどのアプリ設定は GUI で行います。

## 導入

リポジトリのルートから実行します。リンク先の `rex` が既にある場合は実行せず、既存設定とマージしてください。

```fish
set -l config_home $HOME/.config
set -q XDG_CONFIG_HOME[1]; and set config_home $XDG_CONFIG_HOME
mkdir -p "$config_home"
if not test -e "$config_home/rex"; and not test -L "$config_home/rex"
    ln -s "$PWD/.config/rex" "$config_home/rex"
end
```

Rex.app を起動し、`rex config check`、`rex config reload` の順に実行します。`rex` が PATH にない場合は、標準のインストール先なら `"/Applications/Rex.app/Contents/Helpers/Rex Server.rex/Contents/MacOS/rex"` を代わりに使えます。キーが想定どおりに動かない場合は、GUI の **Change Shortcut…** で設定した割り当てが `init.lua` より優先されていないか確認してください。

## GUI 設定

| Settings | 設定値 |
| --- | --- |
| **Terminal → Shell → Startup command** | `/opt/homebrew/bin/fish -l`。標準の新規ウィンドウ・分割でも fish を使うために設定します。 |
| **Terminal → New Sessions → Default folder** | ホームディレクトリ。`⌘T` と `⌘⇧T` のローカル用カスタムアクションは別途 `$HOME` を指定します。 |
| **Terminal → Typography** | `CommitMono-height105-nokern` の Regular（手元の 450 フェイス）、16 pt。 |
| **Terminal → Advanced Font Settings → Fallback fonts** | 順に `Hack Nerd Font`、`Noto Sans CJK JP`。 |
| **Terminal → Keyboard → Option key** | 左 Option を Alt として送る設定（`left_sends_alt`）。両方を Alt にしたい場合は `sends_alt`。 |
| **Themes → Import Theme** | このディレクトリの `colorimetry` を選び、**Dark Mode** のテーマに指定。外観を常に同じにするなら **Interface → Appearance → Color scheme** を Dark にします。 |
| **Terminal → Selection** | テーマ取り込み後に選択色が合わなければ、前景 `#f5d1f3`、背景 `#464364` を指定。正確な端末配色を優先する場合は **Terminal → Colors** の色の置換・コントラスト補正も確認します。 |
| **Interface → Toolbar / Panes** | Toolbar layout は **Above**、Toolbar behavior は **Always show**。余白を抑えるなら Pane style を **Compact**、Pane header behavior を **Hidden**。 |
| **Interface → Padding** | 左右は半セル程度を目安に Padding X で調整。Padding Y は小さめに。WezTerm のように上・下を別々には設定できません。 |
| **Interface → Appearance → Advanced customization** | 使える場合は Window transparency を約 10%（不透明度 90% 相当）に。項目が見当たらない場合は **Developer → Experimental Features → Advanced appearance** を確認します。 |
| **Terminal → Titles → Prefer generated titles** | オフ。[fish の ghq 対応タブタイトル](#タブタイトル)を使うために設定します。 |
| **Interface → Undo Close → Time limit** | `⌘D` で閉じたペインを即座に終了したい場合はオフ。Undo Close を使いたければ既定のままで構いません。 |

### タブタイトル

このリポジトリの [fish 設定](../fish/config.fish)を使う Rex のタブでは、ghq 配下の Git リポジトリにいるとき、`dotfiles/lua` のようにリポジトリ名と現在のディレクトリ名だけを表示します。リポジトリ直下では `dotfiles` と表示します。`~/ghq/local/monaqa/scores` のようなシンボリックリンク経由では、リンク名の `scores` を使います。ghq の管理外では Rex の自動生成に戻します。

**Prefer generated titles** をオフにしてから、新しい fish タブを開いてください。タイトルは fish のプロンプト表示時とコマンド実行前に更新されます。実行中のアプリが独自のタイトルを設定すると、そちらが表示されることがあります。

### `⌘Space` をアプリ切り替えに使う場合

`init.lua` は Rex がキーを受け取ったときの表示切り替えを設定しています。既存の [Karabiner ルール](../../settings/karabiner/hotkeys.json) を有効にしていると、Rex が前面のときも WezTerm が起動します。完全に切り替えるときは、Karabiner 上で起動先を `open -a Rex` に、例外の bundle ID を `^com\.superlogical\.rex$` に変更してください（JSON 文字列内のバックスラッシュは `\\` と書きます）。Karabiner を使わずグローバルに呼び出したい場合は、Spotlight との競合を避けて **Interface → Quick Terminal → Shortcut** を設定できます。ただし Quick Terminal は通常の Rex ウィンドウとは別の端末です。

## 移行後の操作と差分

- `⌘T` でホームに新規タブ、`⌘⇧T` で名前を入力して新規セッション、`⌘S` でセッション検索、`⌘J/K` で前後へ移動します。`⌘F` は Rex 標準の新規ウィンドウです。WezTerm と違い、`⌘F` だけ非ログイン fish にはしていません。
- `⌘H/L` でタブ移動、`⌘⇧H/L` で並べ替え、`⌘D` でペインを閉じます。`⌘_` で下に、JIS の `⌘⇧¥` で右に分割し、`⌥H/J/K/L` で移動します。JIS の記号キーは実際の配列で確認してください。
- `⌘Y` は現在のローカルペインのスクロールバックを、折り返しをつないだ末尾 10,000 行にして、同じセッションの新規タブで Neovim に開きます。Neovim は Homebrew などの PATH から起動し、履歴はファイル名のないバッファに読み込みます。リモートセッションには対応しません。
- `⌘U` の透過切り替え、`⌘Z` の画面共有モード、`⌘⇧U` の文字選択は移植していません。文字選択は macOS の文字ビューアで代用できます。WezTerm の `.worktree/` 専用表示や Neovim アイコン、初期 `187×58`、IME 修飾キーや貼り付け改行の細かな設定にも、同等の設定は入れていません。

参照: [Rex の設定ファイル](https://www.superlogical.com/rex/docs/customize/config) · [Mac Settings](https://www.superlogical.com/rex/docs/reference/mac-settings) · [Mac Actions](https://www.superlogical.com/rex/docs/reference/mac-actions)
