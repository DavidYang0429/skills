# Playwright MCP 登录态脚本

这组脚本用于把 `playwright-mcp` 作为 P1 skill 的一部分一起分发。

目标：

1. 别人拿到整个 `P1 skill/` 目录后，可以直接安装 `playwright-mcp`
2. 自动创建独立 profile 目录
3. 手动登录飞书、抖音一次
4. 验证登录态是否已经写入该 profile

## 前置条件

- 已安装 Codex
- 已安装 Google Chrome
- 已安装 Node.js

## 使用顺序

### 1. 注册 MCP

```bash
node scripts/playwright_mcp/setup-playwright-mcp.mjs
```

如需自定义名字或目录：

```bash
node scripts/playwright_mcp/setup-playwright-mcp.mjs \
  --name playwright-p1 \
  --profile-dir ~/.codex/playwright-mcp-profile \
  --output-dir ~/.codex/playwright-mcp-output
```

### 2. 打开专用 Chrome 登录

```bash
node scripts/playwright_mcp/open-login-browser.mjs
```

在该窗口里登录飞书和抖音一次，然后关闭窗口。

### 3. 验证 profile

```bash
node scripts/playwright_mcp/verify-playwright-profile.mjs
```

正常情况下会看到：

- `has_cookies: true`
- `has_local_storage: true`
- `has_indexeddb: true`
- 最近访问历史里有飞书或抖音页面

## 说明

这些脚本默认写入：

- `~/.codex/playwright-mcp-profile`
- `~/.codex/playwright-mcp-output`

不会触碰日常 Chrome 默认 profile。
