---
name: douyin-transcribe
description: '下载抖音博主视频并转录为文本。全流程：收集视频链接 → 下载视频 → 提取音频 → 豆包ASR语音识别转文字。Use when the user wants to download and transcribe Douyin/TikTok creator videos.'
user-invocable: true
---

> **停止维护提示：** 此 Skill 已停止维护，仅保留供历史参考或自担风险使用；请勿依赖其获得持续更新、兼容性修复或运行保障。

## 版权、来源与平台使用边界

- 仅处理你拥有权利、已获得权利人授权，或法律和平台规则明确允许处理的内容。
- 保留原作者、原始链接、发布时间与授权或使用依据；不得把原视频、音频、完整转写或可替代原内容的材料再分发。
- 不得绕过付费墙、登录/访问控制、反爬机制或其他技术保护措施；本 Skill 不构成法律意见。

# 抖音视频下载与转录 Pipeline

将抖音博主的视频批量下载并转录为中文文本，使用火山引擎豆包流式语音识别。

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

Pipeline 脚本在 `鳌烨说媒/pipeline/` 目录下，首次使用需安装依赖：
```bash
cd "鳌烨说媒/pipeline" && npm install
```

## Configuration

向用户询问以下信息：
1. **抖音博主主页 URL**（如 `https://www.douyin.com/user/XXXXX`）
2. **目标视频数量**（默认 100）
3. **项目目录名称**（用于存放视频、音频、转录文本）
4. **火山引擎凭证**：APP ID（app_key）和 Access Token（access_key）
   - 可通过 `--app-key` / `--access-key` 参数传递
   - 或设置环境变量 `VOLCENGINE_APP_KEY` / `VOLCENGINE_ACCESS_KEY`
   - 或写入 `pipeline/config.json`（参考 `config.example.json`）

## Pipeline Steps

设 `PROJECT` 为项目目录路径，`PIPELINE` 为 `鳌烨说媒/pipeline` 路径。

### Step 1: 收集视频链接

**优先使用已有 cookies（免登录）：**

先检查是否有已保存的 cookies 文件（查找任意项目的 `videos/douyin_cookies.json`）。
如果有，使用 `--cookies` 参数跳过扫码登录。**注意：不要使用 `--headless`，抖音会检测并拦截无头模式。**

```bash
node $PIPELINE/collect.mjs \
  --user-url "<抖音用户主页URL>" \
  --output "$PROJECT/videos/video_list.json" \
  --count <数量> \
  --cookies "<已有cookies路径>" \
  --save-cookies "$PROJECT/videos/douyin_cookies.json"
```

**重要：URL 处理**
- 如果用户提供的是短链接（如 `https://v.douyin.com/xxx`），必须先解析为完整 URL：
  ```bash
  curl -sI -o /dev/null -w "%{redirect_url}" "https://v.douyin.com/xxx"
  ```
  从重定向 URL 中提取 `sec_uid`，拼接为：`https://www.douyin.com/user/<sec_uid>`
- 短链接直接传给 puppeteer 会导致 `ERR_CONNECTION_CLOSED`

**Cookies 机制说明：**
- 即使只有少量 cookies（如7个），导航到 douyin.com 后会自动获取完整 cookies（40+个）
- cookies 通过 `--save-cookies` 保存后可跨项目复用
- cookies 会过期，如果 collect 失败需要重新扫码登录

**无 cookies 时（首次使用，需交互登录）：**

因为脚本需要从 stdin 读取回车确认，而后台运行时 stdin 不可用，需使用触发文件机制：

```bash
rm -f /tmp/dy_continue
cat > /tmp/dy_stdin_helper.sh << 'SCRIPT'
#!/bin/bash
while [ ! -f /tmp/dy_continue ]; do sleep 1; done
rm -f /tmp/dy_continue
echo ""
sleep 7200
SCRIPT
chmod +x /tmp/dy_stdin_helper.sh

bash /tmp/dy_stdin_helper.sh | node $PIPELINE/collect.mjs \
  --user-url "<抖音用户主页URL>" \
  --output "$PROJECT/videos/video_list.json" \
  --count <数量> \
  --save-cookies "$PROJECT/videos/douyin_cookies.json"
```

此步骤会打开 Chrome 浏览器窗口，提示用户：
- 在浏览器中扫码登录抖音
- 登录后告知 Claude，Claude 运行 `touch /tmp/dy_continue` 触发继续
- 脚本自动滚动收集视频链接
- 登录后 cookies 自动保存供下次复用

输出：`$PROJECT/videos/video_list.json`（含视频链接、标题、发布时间、互动数据）

### Step 2: 下载视频

```bash
node $PIPELINE/download.mjs \
  --video-list "$PROJECT/videos/video_list.json" \
  --output-dir "$PROJECT/videos/"
```

自动下载所有视频。三种下载方式自动切换：
1. playApi（从页面数据提取）
2. 网络抓包（合并音视频流）
3. 分离下载后 ffmpeg 合并

如有失败，运行重试：
```bash
node $PIPELINE/retry-download.mjs \
  --video-list "$PROJECT/videos/video_list.json" \
  --results "$PROJECT/videos/download_results.json" \
  --output-dir "$PROJECT/videos/"
```

### Step 3: 提取音频

```bash
bash $PIPELINE/extract-audio.sh \
  --input-dir "$PROJECT/videos/" \
  --output-dir "$PROJECT/audio/" \
  --ffmpeg-path ~/miniconda3/bin/ffmpeg
```

将视频转换为 16kHz 单声道 WAV 格式，适合语音识别。

### Step 4: 语音转文本

```bash
python3 $PIPELINE/transcribe.py \
  --audio-dir "$PROJECT/audio/" \
  --output-dir "$PROJECT/transcripts/" \
  --video-list "$PROJECT/videos/video_list.json" \
  --app-key "<APP_ID>" \
  --access-key "<ACCESS_TOKEN>" \
  --timeout 900
```

使用豆包流式语音识别（Seed-ASR）将音频转录为中文文本。
`--video-list` 参数用于将视频的点赞、评论、收藏、转发、播放数据写入转录文件。
`--timeout 900` 对直播回放等大文件很重要，默认300秒会导致大文件超时卡死。
输出：Markdown 文件，包含模型信息、互动数据和转录文本。
脚本支持断点续传：已有转录文件（>200字节）会自动跳过，卡死后可直接重启。

## Post-Pipeline

完成后报告统计信息：
- 每个步骤的成功/失败/跳过数量
- 列出失败的文件（如有）
- 建议对下载失败的文件运行 retry-download

## Troubleshooting

- **ERR_CONNECTION_CLOSED**: 抖音拦截了 headless Chrome 或短链接。不要用 `--headless`，短链接需先 curl 解析为完整 URL
- **Cookies 只有几个 / 获取到 0 个 cookies**: 正常现象，setCookie 后需先导航到 douyin.com 才能获取完整 cookies。collect.mjs 已自动处理
- **QR登录 + stdin 不可用**: 使用触发文件机制（见 Step 1 无 cookies 部分），Claude 通过 `touch /tmp/dy_continue` 发送回车
- **下载失败**: CDN 链接会过期，收集后尽快下载；运行 retry-download 通常可修复部分失败
- **ffmpeg 找不到**: 用 `--ffmpeg-path ~/miniconda3/bin/ffmpeg` 指定路径
- **ASR 返回 403**: 确认已在火山引擎控制台开通语音识别服务
- **ASR 超时**: 大文件可增加 `--timeout` 参数值
- **转录为空**: 某些视频可能是纯图片/纯音乐/无人声内容（如活动海报视频）
- **Execution context destroyed（滚动崩溃）**: 抖音页面在滚动时可能触发导航（如弹窗/重定向），导致 `page.evaluate()` 崩溃。collect.mjs 已加 try-catch 处理：滚动错误会自动重试，外层 try-finally 确保崩溃时也保存已收集数据
