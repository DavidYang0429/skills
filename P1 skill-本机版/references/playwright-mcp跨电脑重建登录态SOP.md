# Playwright MCP 跨电脑重建登录态 SOP

## 目标

把浏览器登录态方案做成一套可以在任意电脑上重建的标准流程。

这份 SOP 的目标不是复制某台电脑上的 cookies 或 profile，而是：

1. 在新电脑上快速搭建 `playwright-mcp`
2. 建立独立的自动化浏览器 profile
3. 在该 profile 中手动登录飞书、抖音等站点一次
4. 后续长期复用这套 profile

核心原则：

**每台电脑都维护自己的自动化专用 profile，不直接复制别的电脑的浏览器 profile。**

原因很简单：

- 很多站点会做设备风控
- cookies、localStorage、IndexedDB 可能与系统环境或浏览器版本相关
- 直接复制旧 profile 到新电脑，容易失效或触发二次验证

## 适用范围

- Codex + MCP 工作流
- 飞书
- 抖音
- 其他依赖 cookies / localStorage / IndexedDB 的站点

## 标准架构

每台电脑统一采用下面这套结构：

```text
Codex
-> 配置一个 playwright-mcp server
-> 指向一套独立 user-data-dir
-> 指向一套独立 output-dir
-> 人工登录一次
-> 后续所有自动化任务复用该 profile
```

推荐目录命名：

```text
~/.codex/playwright-mcp-profile
~/.codex/playwright-mcp-output
```

不要使用：

- 日常 Chrome 默认 profile
- 系统正在长期使用的主浏览器 profile
- 临时 `/tmp` 目录作为长期登录态目录

## 前置条件

新电脑至少需要：

1. 安装 Codex
2. 安装 Google Chrome
3. 安装 Node.js 和 npm / npx
4. 能正常运行 `npx`

基础检查命令：

```bash
command -v codex
command -v npx
node -v
npm -v
```

## 步骤 1：准备目录

先创建两套目录：

```bash
mkdir -p ~/.codex/playwright-mcp-profile ~/.codex/playwright-mcp-output
```

含义：

- `playwright-mcp-profile`：保存 cookies、localStorage、IndexedDB、浏览历史等浏览器状态
- `playwright-mcp-output`：保存 MCP 运行输出和会话快照

如果你拿到的是整个 `P1 skill/` 目录，也可以直接使用随 skill 附带的脚本：

```text
scripts/playwright_mcp/setup-playwright-mcp.mjs
scripts/playwright_mcp/open-login-browser.mjs
scripts/playwright_mcp/verify-playwright-profile.mjs
```

## 步骤 2：写入 Codex 配置

如果你不想手改 `~/.codex/config.toml`，优先使用：

```bash
node scripts/playwright_mcp/setup-playwright-mcp.mjs
```

这个脚本会：

1. 检查 `codex` 和 `npx`
2. 创建 profile / output 目录
3. 通过 `codex mcp add` 注册 `playwright-mcp`

打开：

```text
~/.codex/config.toml
```

加入下面这段：

```toml
[mcp_servers.playwright]
command = "npx"
args = [
  "-y",
  "@playwright/mcp@latest",
  "--browser",
  "chrome",
  "--caps",
  "vision,pdf",
  "--user-data-dir",
  "/ABS/PATH/TO/playwright-mcp-profile",
  "--output-dir",
  "/ABS/PATH/TO/playwright-mcp-output",
  "--save-session",
]
```

把路径替换成当前电脑的真实绝对路径。

macOS 常见写法：

```toml
[mcp_servers.playwright]
command = "npx"
args = [
  "-y",
  "@playwright/mcp@latest",
  "--browser",
  "chrome",
  "--caps",
  "vision,pdf",
  "--user-data-dir",
  "/Users/你的用户名/.codex/playwright-mcp-profile",
  "--output-dir",
  "/Users/你的用户名/.codex/playwright-mcp-output",
  "--save-session",
]
```

## 步骤 3：确认 MCP 已注册

运行：

```bash
codex mcp list
```

正常情况下应看到一条名为 `playwright` 的 server。

如果没有看到，优先检查：

1. `config.toml` 的 TOML 语法是否正确
2. 路径是否写成绝对路径
3. `npx` 是否可用

## 步骤 4：启动专用 Chrome Profile

首次登录必须用这套专用 profile 打开 Chrome，而不是日常浏览器窗口。

macOS 示例：

```bash
open -na "Google Chrome" --args \
  --user-data-dir=/Users/你的用户名/.codex/playwright-mcp-profile \
  --new-window \
  https://www.feishu.cn \
  https://www.douyin.com
```

说明：

- `-na "Google Chrome"`：启动独立 Chrome 实例
- `--user-data-dir=...`：强制使用自动化专用 profile
- 这一步打开的窗口，就是以后自动化要复用的登录源

## 步骤 5：手动登录目标站点

在刚才那个专用 Chrome 窗口中：

1. 登录飞书
2. 登录抖音
3. 打开实际要用的页面一次

建议至少访问一次：

- 飞书多维表格页面
- 抖音主页或目标账号主页

原因：

- 有些站点只有真正进入业务页面后，才会把完整状态写入 cookies / localStorage / IndexedDB

## 步骤 6：关闭专用 Chrome 窗口

登录完成后，把刚才那个专用 Chrome 窗口关掉。

这一步很重要。

原因：

- 如果这个 profile 仍被 Chrome 占用，`playwright-mcp` 后续启动浏览器时会遇到 `SingletonLock`
- Chrome 会拒绝第二个进程同时使用同一个 profile，避免数据损坏

标准规则：

**人工登录时可以开这个窗口；自动化运行前要把这个窗口关掉。**

## 步骤 7：验证登录态已落盘

### 方式 A：验证 Codex 侧配置

```bash
codex mcp list
```

确认 `playwright` 仍在。

### 方式 B：验证 profile 目录已产生站点状态文件

```bash
find ~/.codex/playwright-mcp-profile/Default -maxdepth 2 \
  \( -name 'Cookies' -o -name 'Local Storage' -o -name 'IndexedDB' \) -print
```

正常情况下至少会看到：

- `Cookies`
- `Local Storage`
- `IndexedDB`

### 方式 C：验证站点访问历史

```bash
sqlite3 ~/.codex/playwright-mcp-profile/Default/History \
  "select url from urls order by last_visit_time desc limit 20;"
```

如果刚刚登录过飞书或抖音，应该能看到对应域名记录。

## 步骤 8：开始正常使用

完成上面步骤后，这台电脑上后续所有任务都走这套流程：

```text
新开 Codex 会话
-> 使用 playwright MCP
-> 自动拉起 Chrome
-> 复用 ~/.codex/playwright-mcp-profile
-> 不再重复登录
```

建议使用规则：

1. 日常人工浏览用你自己的 Chrome
2. 自动化任务只用专用 profile
3. 不混用默认 profile 和自动化 profile

## 新电脑重建最短路径

如果只是想最快在另一台电脑上重建，按这个最短路径执行：

1. 安装 `Codex`、`Chrome`、`Node`
2. 创建 `~/.codex/playwright-mcp-profile` 和 `~/.codex/playwright-mcp-output`
3. 在 `~/.codex/config.toml` 写入 `playwright` MCP 配置
4. 运行 `codex mcp list` 确认 server 已注册
5. 用该 profile 启动专用 Chrome
6. 手动登录飞书和抖音
7. 关闭该专用 Chrome 窗口
8. 新开 Codex 会话，开始复用登录态

## 不推荐做法

以下做法不要作为标准流程：

1. 直接复制另一台电脑的完整 Chrome profile
2. 复用日常 Chrome 默认 profile 给自动化使用
3. 只导 cookies，不保留 localStorage / IndexedDB
4. 在 profile 正被人工 Chrome 占用时，强行让自动化进程也去打开它

## 常见故障

### 1. `codex mcp list` 看不到 `playwright`

优先检查：

- `config.toml` 语法是否正确
- `mcp_servers.playwright` 名称是否写对
- `npx` 是否存在

### 2. 自动化启动时报 `SingletonLock`

原因：

- 专用 Chrome 窗口还开着

处理：

1. 关闭使用该 profile 的 Chrome 窗口
2. 再次运行自动化任务

### 3. 能打开站点，但又要求重新登录

原因通常有三类：

1. 登录时并不是在专用 profile 中完成的
2. 登录后没有访问实际业务页面，状态没完全落盘
3. 站点风控触发，需要该电脑重新验证

处理：

1. 用专用 profile 重新打开 Chrome
2. 重新登录
3. 进入真实业务页一次
4. 关闭窗口
5. 再让 `playwright-mcp` 接管

### 4. 从别的电脑复制 profile 后登录失效

这属于预期内风险，不建议把“复制 profile”作为标准迁移方式。

正确处理：

1. 保留该 profile 目录
2. 在当前电脑上重新手动登录一次
3. 让这台电脑形成自己的稳定 profile

## 结论

这套方案可以跨电脑复用，但复用的是：

- 架构
- 配置模板
- 目录约定
- 执行步骤

不是直接复用某一台电脑导出的浏览器状态文件。

一句话版本：

**每台电脑各自创建自己的 `playwright-mcp-profile`，各自登录一次，后续长期复用。**
