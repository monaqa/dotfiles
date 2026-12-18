local home = assert(os.getenv("HOME"), "HOME is not set")
local fish = "/opt/homebrew/bin/fish"
local terminal = "com.superlogical.terminal"
local path = table.concat({
    "/opt/homebrew/bin",
    "/opt/homebrew/sbin",
    "/usr/local/bin",
    "/usr/bin",
    "/bin",
    "/usr/sbin",
    "/sbin",
    home .. "/.local/bin",
    home .. "/.cargo/bin",
    home .. "/.deno/bin",
}, ":")

local function shell_layout(options)
    return rex.layout.block { flavor = terminal .. ".shell", options = options }
end

local function home_shell_layout()
    return shell_layout { cwd = home, command = { fish, "-l" }, shell = "none" }
end

rex.action {
    name = "new_tab_home",
    title = "New Tab at Home",
    run = function(ctx)
        if not ctx.session_id or ctx.server then
            rex.client.queue("client.tab.new")
            return
        end
        assert(rex.session.new_window { layout = home_shell_layout() })
    end,
}

rex.action {
    name = "new_named_session",
    title = "New Named Session at Home",
    run = function(ctx)
        if ctx.server then
            rex.client.queue("session.new.on_host")
            return
        end
        local name, reason, detail = rex.ui.input { title = "Create new Rex session", placeholder = "Session name" }
        if not name then
            if reason == "cancelled" or reason == "timeout" then
                return
            end
            error(detail or reason, 0)
        end
        name = name:match("^%s*(.-)%s*$")
        if name == "" then
            return
        end
        local created = assert(rex.call("session.create", {
            label = name,
            initial_windows = { { layout = home_shell_layout() } },
        }))
        rex.client.queue("session.select", { session_id = created.session_id })
    end,
}

local function capture_scrollback()
    local limit = 960 * 1024
    local first = assert(rex.block.call(terminal, "format", { format = "text", unwrap = true, max_bytes = limit }))
    local chunks, offset = { first.content }, #first.content
    if first.id then
        repeat
            local part = assert(rex.block.call(terminal, "blob_read", {
                id = first.id,
                offset = offset,
                max_bytes = limit,
            }))
            chunks[#chunks + 1] = part.data
            offset = offset + #part.data
        until part.eof
    end
    local text = table.concat(chunks)

    -- Skip the final newline when counting backwards; it terminates a line rather than adding one.
    local reversed = text:reverse()
    local pos = reversed:sub(1, 1) == "\n" and 2 or 1
    for _ = 1, 10000 do
        local newline = reversed:find("\n", pos, true)
        if not newline then
            return text
        end
        pos = newline + 1
    end
    return text:sub(#text - pos + 3)
end

rex.action {
    name = "scrollback_in_nvim",
    title = "Open Scrollback in Neovim",
    run = function(ctx)
        if ctx.server or not ctx.block_id then
            error("Select a terminal in a local Rex session first.", 0)
        end
        local text = capture_scrollback()
        local tmp = assert(rex.exec { "/usr/bin/mktemp", "-t", "rex-scrollback" })
        assert(tmp.ok, tmp.stderr)
        local filename = tmp.stdout:gsub("\n$", "")
        local ok, err = pcall(function()
            local file = assert(io.open(filename, "wb"))
            local written, write_err = file:write(text)
            local closed, close_err = file:close()
            assert(written, write_err)
            assert(closed, close_err)
            assert(rex.session.new_window {
                layout = shell_layout {
                    shell = "none",
                    env = { PATH = path },
                    -- Unlink after opening, so the pathname isn't left behind while Neovim runs.
                    command = {
                        "/bin/sh",
                        "-c",
                        'exec 3<"$1" && /bin/rm -f "$1" && exec nvim -n - <&3 3<&-',
                        "rex-scrollback",
                        filename,
                    },
                },
            })
        end)
        if not ok then
            os.remove(filename)
            error(err, 0)
        end
    end,
}

rex.bind("cmd+enter", "client.window.fullscreen.toggle")
-- rex.bind("cmd+space", "client.visibility.toggle")
rex.bind("cmd+[KeyF]", "client.window.new")

rex.bind("ctrl+[KeyQ]", terminal .. ".write", { data = "\017" })
rex.unbind("ctrl+tab")
rex.unbind("ctrl+shift+tab")
-- rex.unbind("ctrl+shift+[IntlRo]")
-- rex.unbind("ctrl+shift+[Minus]")

rex.bind("cmd+shift+[Digit1]", "client.font.reset")
rex.bind("cmd+ctrl+[Digit0]", "client.font.reset")
rex.bind("cmd+[Minus]", "client.font.decrease")
rex.bind("cmd+shift+[Semicolon]", "client.font.increase")

rex.bind("cmd+[KeyT]", "new_tab_home")
rex.bind("cmd+shift+[KeyT]", "new_named_session")
rex.bind("cmd+[KeyS]", "session.switch")
rex.bind("cmd+[KeyJ]", "session.next")
rex.bind("cmd+[KeyK]", "session.previous")
rex.bind("cmd+[KeyH]", "client.tab.previous")
rex.bind("cmd+[KeyL]", "client.tab.next")
rex.bind("cmd+shift+[KeyH]", "client.tab.move.backward")
rex.bind("cmd+shift+[KeyL]", "client.tab.move.forward")
rex.bind("cmd+[KeyD]", "pane.close")

-- Underscore is on different physical keys on JIS and US layouts.
rex.bind("cmd+shift+[IntlRo]", "pane.split.down")
rex.bind("cmd+shift+[Minus]", "pane.split.down")
rex.bind("cmd+shift+[IntlYen]", "pane.split.right")
rex.bind("alt+[KeyH]", "pane.focus", { direction = "left", wrap = false })
rex.bind("alt+[KeyJ]", "pane.focus", { direction = "down", wrap = false })
rex.bind("alt+[KeyK]", "pane.focus", { direction = "up", wrap = false })
rex.bind("alt+[KeyL]", "pane.focus", { direction = "right", wrap = false })

rex.bind("cmd+[KeyY]", "scrollback_in_nvim")
