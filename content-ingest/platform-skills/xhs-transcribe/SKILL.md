---
name: xhs-transcribe
description: '下载小红书博主视频并转录为文本。全流程：收集视频链接 → 下载视频 → 提取音频 → 豆包ASR语音识别转文字。Use when the user wants to download and transcribe Xiaohongshu/RED creator videos.'
user-invocable: true
---

> **停止维护提示：** 此 Skill 已停止维护，仅保留供历史参考或自担风险使用；请勿依赖其获得持续更新、兼容性修复或运行保障。

## 版权、来源与平台使用边界

- 仅处理你拥有权利、已获得权利人授权，或法律和平台规则明确允许处理的内容。
- 保留原作者、原始链接、发布时间与授权或使用依据；不得把原视频、音频、完整转写或可替代原内容的材料再分发。
- 不得绕过付费墙、登录/访问控制、反爬机制或其他技术保护措施；本 Skill 不构成法律意见。

# 小红书视频下载与转录 Pipeline

将小红书博主的视频批量下载并转录为中文文本，使用火山引擎豆包流式语音识别。

## Prerequisites

执行前先检查环境：

```bash
node --version          # 需要 Node.js >= 18
python3 --version       # 需要 Python 3.8+
python3 -c "import aiohttp"  # 需要 aiohttp（pip install aiohttp）
ffmpeg -version         # 需要 ffmpeg（也可指定路径）
```

如果 ffmpeg 不在 PATH，检查 `~/miniconda3/bin/ffmpeg`。
Chrome 默认位置: `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`

Pipeline 脚本在 `各博主资源/鳌烨说媒/pipeline/` 目录下，首次使用需安装依赖：
```bash
cd "各博主资源/鳌烨说媒/pipeline" && npm install
```

需要的 npm 包: `puppeteer-core`, `puppeteer-extra`, `puppeteer-extra-plugin-stealth`

## 重要说明: 小红书反爬机制

小红书有非常严格的反爬措施:
- **必须使用 Stealth 插件** (`puppeteer-extra-plugin-stealth`)
- **必须使用非无头模式** (`headless: false`)
- **Cookies 有效期短** — 每次操作前需检查 cookies 是否过期
- **笔记页面需要 `xsec_token`** — 从用户主页 API 获取，附加到笔记 URL 才能访问
- **无法纯 HTTP 抓取** — 视频数据需要 JavaScript 渲染

## Configuration

向用户询问以下信息：
1. **小红书博主主页 URL**（如 `https://www.xiaohongshu.com/user/profile/XXXXX`）
2. **目标视频数量**（默认 200）
3. **项目目录名称**（用于存放视频、音频、转录文本）
4. **火山引擎凭证**：APP ID（app_key）和 Access Token（access_key）
   - 可通过 `--app-key` / `--access-key` 参数传递
   - 或设置环境变量 `VOLCENGINE_APP_KEY` / `VOLCENGINE_ACCESS_KEY`
   - 已知凭证: app_key=`2457512766`, access_key=`zhUPSjd4JMH7cmIjmgDkY1xEsz7S0X31`

## Pipeline Steps

设 `PROJECT` 为项目目录路径，`PIPELINE` 为 `各博主资源/鳌烨说媒/pipeline` 路径。

### Step 0: 检查/刷新 Cookies

**小红书 cookies 有效期较短**，每次操作前先检查：

```bash
# 检查是否有已保存的 cookies
ls "$PROJECT/videos/xhs_cookies.json" 2>/dev/null
# 或使用其他博主的 cookies（通用）
ls "各博主资源/鳌烨说媒/videos/xhs_cookies.json"
```

如果 cookies 过期或不存在，需要打开浏览器让用户扫码登录：
1. 使用 Puppeteer + Stealth 打开 `https://www.xiaohongshu.com`
2. 等待用户用手机小红书 App 扫码登录
3. 检测 `web_session` cookie 存在且有效后保存

**检测登录成功的方法**: 检查 cookies 中是否有 `web_session` 且长度 > 20。

### Step 1: 收集视频链接 + 下载视频 (一键完成)

使用 `xhs-pipeline.mjs` 一键完成收集和下载：

```bash
cd "$PIPELINE"
node xhs-pipeline.mjs \
  --profile-url "USER_PROFILE_URL" \
  --output-dir "$PROJECT" \
  --cookies "COOKIES_PATH" \
  --prefix "小红书" \
  --count 200
```

**多博主模式** — 创建 JSON 配置文件后一键处理多个博主：

```bash
node xhs-pipeline.mjs --bloggers bloggers.json --cookies "COOKIES_PATH"
```

配置文件格式:
```json
[
  {
    "name": "博主名",
    "profileUrl": "https://www.xiaohongshu.com/user/profile/XXX",
    "outputDir": "/path/to/project/各博主资源/博主名",
    "count": 200
  }
]
```

**工作流程**:
1. 访问用户主页，拦截 profile API 获取视频笔记列表（含 noteId、title、stats、xsec_token）
2. 滚动加载更多笔记直到达到目标数量
3. 保存 `xhs_note_list.json` 到 `videos/` 目录
4. 对每个笔记：
   - 先尝试 CDN 直接下载（如果有 videoKey）
   - 再尝试打开笔记页面（带 xsec_token），从 `__INITIAL_STATE__` 或 `<video>` 元素提取视频 URL
   - 最后尝试网络请求拦截

输出: `videos/小红书_001_标题.mp4`, `videos/xhs_note_list.json`, `videos/xhs_download_results.json`

也可分步执行（使用原始脚本）：

```bash
# 仅收集
node xhs-collect.mjs --user-url "URL" --output "$PROJECT/videos/xhs_note_list.json" --cookies "COOKIES_PATH" --save-cookies "COOKIES_PATH" --count 200

# 仅下载
node xhs-download.mjs --note-list "$PROJECT/videos/xhs_note_list.json" --output-dir "$PROJECT/videos" --cookies "COOKIES_PATH" --prefix "小红书"
```

### Step 2: 提取音频

```bash
bash "$PIPELINE/extract-audio.sh" \
  --input-dir "$PROJECT/videos" \
  --output-dir "$PROJECT/audio" \
  --ffmpeg-path "$HOME/miniconda3/bin/ffmpeg"
```

将 MP4 转换为 WAV（16kHz, mono, PCM s16le）用于语音识别。
已有的 WAV 文件会自动跳过（增量处理）。

### Step 3: 转录文本

```bash
python3 "$PIPELINE/transcribe.py" \
  --audio-dir "$PROJECT/audio" \
  --output-dir "$PROJECT/transcripts" \
  --video-list "$PROJECT/videos/xhs_note_list.json" \
  --app-key "2457512766" \
  --access-key "zhUPSjd4JMH7cmIjmgDkY1xEsz7S0X31"
```

使用 **豆包流式语音识别** (Volcengine Doubao streaming ASR bigmodel_nostream):
- WebSocket 协议，二进制帧 + gzip 压缩
- 支持长音频分段上传（每段 200ms / 6400 bytes）
- 自动标点、ITN（数字转换）、DDC（领域检测）
- 已有转录会自动跳过（增量处理）

**如果使用 conda python**: `$HOME/miniconda3/bin/python3`

输出: `transcripts/小红书_001_标题.md`

### Step 4: 注入互动数据

```bash
python3 "$PIPELINE/xhs-inject-stats.py" \
  --note-list "$PROJECT/videos/xhs_note_list.json" \
  --transcript-dir "$PROJECT/transcripts" \
  --prefix "小红书"
```

在转录文件中添加点赞、评论、收藏、分享数据。

## 输出文件格式

每个转录文件 (`小红书_001_标题.md`) 格式:

```markdown
# 小红书_001_标题

**模型**: 豆包流式语音识别 | **语言**: 中文

**数据**: 点赞 555 | 评论 12 | 收藏 30 | 分享 5

---

## 转录文本

[完整的语音转文字内容]
```

## 目录结构

```
各博主资源/
├── 博主名/
│   ├── videos/
│   │   ├── xhs_note_list.json        # 笔记列表（含 noteId, stats, xsecToken）
│   │   ├── xhs_download_results.json  # 下载结果日志
│   │   ├── xhs_cookies.json           # 小红书 cookies（通用）
│   │   ├── 小红书_001_标题.mp4
│   │   ├── 小红书_002_标题.mp4
│   │   └── ...
│   ├── audio/
│   │   ├── 小红书_001_标题.wav
│   │   └── ...
│   └── transcripts/
│       ├── 小红书_001_标题.md
│       └── ...
└── 鳌烨说媒/pipeline/          # 共享脚本目录
    ├── xhs-pipeline.mjs        # 一键收集+下载
    ├── xhs-collect.mjs         # 收集笔记链接
    ├── xhs-download.mjs        # 下载视频
    ├── xhs-download-fast.mjs   # 快速下载（单实例）
    ├── extract-audio.sh        # 提取音频
    ├── transcribe.py           # 豆包 ASR 转录
    ├── xhs-inject-stats.py     # 注入互动数据
    └── lib/
        ├── args.mjs            # CLI 参数解析
        └── downloader.mjs      # 下载工具
```

## Troubleshooting

### Cookies 过期（Profile API 返回 0 笔记）
删除旧 cookies 并重新扫码登录。小红书 cookies 有效期较短（几小时到几天）。

### 笔记页面 302 到 404/sec_XXX（error_code=300031）
这是小红书的安全检查。解决方案:
1. 确保使用 `puppeteer-extra-plugin-stealth`
2. 确保 `headless: false`（非无头模式）
3. 从 profile API 获取 `xsec_token` 并附加到笔记 URL
4. 先访问首页/profile 建立会话再访问笔记

### 下载失败（All methods failed）
可能原因:
- 视频已被删除/下架
- CDN 链接过期
- 网络问题

使用 `--start-index` 参数从失败位置恢复。

### ASR 转录失败
- 检查 Volcengine 凭证是否正确
- 确认音频格式为 WAV 16kHz mono
- 使用 `--retries 5` 增加重试次数
