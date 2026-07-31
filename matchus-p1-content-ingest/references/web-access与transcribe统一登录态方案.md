# web-access 与 transcribe 统一登录态方案

## 相关文档

如果目标是把这套登录态方案迁移到新电脑，优先看：

- [playwright-mcp跨电脑重建登录态SOP.md](./playwright-mcp跨电脑重建登录态SOP.md)

## 目标

解决 `web-access` 与 `douyin-transcribe` / `xhs-transcribe` 各自维护登录态，导致重复登录的问题。

核心原则只有一条：

**真实 Chrome 是唯一登录源，cookies JSON 只是临时快照。**

## 适用范围

- 抖音视频下载与转录
- 小红书视频下载与转录
- web-access 站内搜索、详情核查、互动数据读取

## 统一策略

### 1. 单一真实来源

- 用户始终只在日常 Chrome 中登录抖音 / 小红书。
- `web-access` 直接复用这套登录态。
- `douyin_cookies.json` / `xhs_cookies.json` 不视为长期资产，只视为跑批前导出的临时快照。

### 2. 跑批前固定检查

每次执行下载 / 转录前，必须先做：

1. 检查真实 Chrome 是否已登录目标平台。
2. 检查 cookies 文件是否存在。
3. 检查 cookies 文件是否仍然可用。
4. 只有检查通过，才允许进入 collect / download / transcribe。

### 3. 登录失效时的处理顺序

如果 pipeline 报登录失效，不要直接重复扫码。按以下顺序处理：

1. 先在真实 Chrome 中确认页面是否仍然登录。
2. 如果真实 Chrome 还登录，则优先刷新 cookies 快照。
3. 如果真实 Chrome 也失效，再做一次人工登录。
4. 登录恢复后，重新导出 cookies，再重跑 pipeline。

## 标准工作流

### 场景 A：先核查，后批量转录

适合重点博主、重点视频。

```text
web-access 站内搜索 / 账号核查
-> 确认目标账号和视频有效
-> 确认真实 Chrome 登录态正常
-> 刷新 cookies 快照
-> collect / download / extract-audio / transcribe
```

### 场景 B：直接批量转录

适合已确认稳定的博主列表。

```text
检查真实 Chrome 登录态
-> 检查 / 刷新 cookies 快照
-> collect
-> download
-> extract-audio
-> transcribe
-> 失败分类
```

## 抖音执行 SOP

### 0. 前提

- 已在真实 Chrome 登录抖音
- 已安装并验证 `web-access`
- pipeline 目录存在：
  `/Users/davidy/Desktop/项目/Matchus/各博主资源/鳌烨说媒/pipeline`

### 1. 检查环境

```bash
node --version
python3 --version
python3 -c "import aiohttp"
ffmpeg -version
```

### 2. 准备项目目录

```bash
PROJECT="/Users/davidy/Desktop/项目/Matchus/各博主资源/某博主"
PIPELINE="/Users/davidy/Desktop/项目/Matchus/各博主资源/鳌烨说媒/pipeline"
mkdir -p "$PROJECT/videos" "$PROJECT/audio" "$PROJECT/transcripts"
```

### 3. 优先复用 cookies 快照

如果已有 cookies：

```bash
ls "$PROJECT/videos/douyin_cookies.json"
```

如果没有，则使用其他项目里最近有效的 cookies：

```bash
find "/Users/davidy/Desktop/项目/Matchus/各博主资源" -name douyin_cookies.json
```

### 4. 收集视频链接

```bash
node "$PIPELINE/collect.mjs"   --user-url "<抖音主页URL>"   --output "$PROJECT/videos/video_list.json"   --count 100   --cookies "$PROJECT/videos/douyin_cookies.json"   --save-cookies "$PROJECT/videos/douyin_cookies.json"
```

如果 cookies 失效：

- 回到真实 Chrome 手动确认仍已登录
- 如仍已登录，则重新触发 collect 保存最新 cookies
- 如已掉线，再扫码登录一次

### 5. 下载视频

```bash
node "$PIPELINE/download.mjs"   --video-list "$PROJECT/videos/video_list.json"   --output-dir "$PROJECT/videos"
```

### 6. 提取音频

```bash
bash "$PIPELINE/extract-audio.sh"   --input-dir "$PROJECT/videos"   --output-dir "$PROJECT/audio"   --ffmpeg-path "$HOME/miniconda3/bin/ffmpeg"
```

### 7. 转录文本

```bash
python3 "$PIPELINE/transcribe.py"   --audio-dir "$PROJECT/audio"   --output-dir "$PROJECT/transcripts"   --video-list "$PROJECT/videos/video_list.json"   --app-key "$VOLCENGINE_APP_KEY"   --access-key "$VOLCENGINE_ACCESS_KEY"   --timeout 900
```

## 小红书执行 SOP

### 0. 前提

- 已在真实 Chrome 登录小红书
- cookies 有效期短，默认每次跑批前都要重新确认

### 1. 准备项目目录

```bash
PROJECT="/Users/davidy/Desktop/项目/Matchus/各博主资源/某博主"
PIPELINE="/Users/davidy/Desktop/项目/Matchus/各博主资源/鳌烨说媒/pipeline"
mkdir -p "$PROJECT/videos" "$PROJECT/audio" "$PROJECT/transcripts"
```

### 2. 检查 / 刷新 cookies

```bash
ls "$PROJECT/videos/xhs_cookies.json"
```

如果 collect 或 pipeline 返回 0 笔记、302、404、sec_XXX、error_code=300031，优先判断为 cookies 失效或会话无效。

### 3. 收集并下载

```bash
cd "$PIPELINE"
node xhs-pipeline.mjs   --profile-url "<小红书主页URL>"   --output-dir "$PROJECT"   --cookies "$PROJECT/videos/xhs_cookies.json"   --prefix "小红书"   --count 200
```

### 4. 提取音频

```bash
bash "$PIPELINE/extract-audio.sh"   --input-dir "$PROJECT/videos"   --output-dir "$PROJECT/audio"   --ffmpeg-path "$HOME/miniconda3/bin/ffmpeg"
```

### 5. 转录文本

```bash
python3 "$PIPELINE/transcribe.py"   --audio-dir "$PROJECT/audio"   --output-dir "$PROJECT/transcripts"   --video-list "$PROJECT/videos/xhs_note_list.json"   --app-key "$VOLCENGINE_APP_KEY"   --access-key "$VOLCENGINE_ACCESS_KEY"
```

## 失败分类

不要把所有失败都归结为“重新登录”。建议按以下顺序判断：

### A. 登录态问题

典型特征：

- 跳登录页
- collect 返回 0 条
- 302 / 404 / sec_XXX
- 需要扫码

处理：

1. 先检查真实 Chrome 是否仍登录
2. 刷新 cookies 快照
3. 必要时重新人工登录

### B. 下载问题

典型特征：

- collect 成功
- download 失败
- CDN 链接过期
- 某些单条视频失效

处理：

- 优先重跑下载
- 必要时重新 collect 刷新视频源链接

### C. ASR 问题

典型特征：

- 下载成功
- 音频已生成
- 转录失败或超时

处理：

- 检查豆包凭证
- 增大 timeout
- 检查音频格式是否正确
- 如果使用的是豆包流式语音识别 2.0 时长包，确认 `resource_id` 使用的是 `volc.seedasr.sauc.duration`
- 如果脚本仍使用旧值 `volc.bigasr.sauc.duration`，即使 `APP ID` 和 `Access Token` 正确，也可能直接返回 `403`

已验证故障模式：

- 现象：下载成功、音频已生成，但转写阶段返回 `403 Invalid response status`
- 根因：脚本仍使用旧版 `resource_id`
- 修正：改为 `volc.seedasr.sauc.duration`
- 结果：单条抖音视频已成功转写出文本

## 操作纪律

1. 真实 Chrome 是唯一登录源。
2. cookies 文件默认短命，不长期迷信复用。
3. 每次批处理前先检查登录态，而不是失败后才补救。
4. `web-access` 负责核查和定位，transcribe pipeline 负责批量下载和转录。
5. 先确认内容值得转，再启动批量 pipeline，减少无效登录和无效下载。
6. 每次失败都必须留痕，记录失败时间、平台、步骤、报错、判断原因、处理动作和结果。
7. 同类失败连续出现两次以上，不再按个案处理，必须总结成固定故障模式。

## 最小结论

这套策略不能保证平台永远不让你重新登录，但能把“重复登录”降到最低：

- 登录维护只放在真实 Chrome
- cookies 只做临时快照
- 跑批前固定检查
- 失效时先刷新，不直接从零登录
