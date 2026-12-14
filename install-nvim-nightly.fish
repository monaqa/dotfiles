#!/usr/bin/env fish

if test (uname -s) != Darwin; or test (uname -m) != arm64
    echo 'このスクリプトは Apple Silicon の macOS 用です。' >&2
    exit 1
end

set -l releases "$HOME/.local/opt/nvim-nightly"
set -l bin_dir "$HOME/.local/bin"
set -l link "$bin_dir/nvim-nightly"
set -l asset nvim-macos-arm64
set -l url "https://github.com/neovim/neovim/releases/download/nightly/$asset.tar.gz"

if test -e "$link"; or test -L "$link"
    if not test -L "$link"; or not string match -q -- "$releases/nightly.*/$asset/bin/nvim" (readlink "$link")
        echo "既存の $link はこのスクリプトで作成したリンクではないため、上書きしません。" >&2
        exit 1
    end
end

mkdir -p "$releases" "$bin_dir"; or exit 1
set -l release (mktemp -d "$releases/nightly.XXXXXXXX"); or exit 1
set -l archive "$release/$asset.tar.gz"
set -l nvim "$release/$asset/bin/nvim"

# 更新に失敗しても、展開済みの旧版を残す。
if curl --fail --location --output "$archive" "$url"
    and tar -xzf "$archive" -C "$release"
    and test -x "$nvim"
    and rm "$archive"
    and ln -sfn "$nvim" "$link"
    echo "インストール完了: $link"
else
    rm -rf -- "$release"
    echo 'Neovim nightly のインストールに失敗しました。' >&2
    exit 1
end
