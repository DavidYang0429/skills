# Skills 技能库与自动化工作流指南 (Agent Skills Repository)

欢迎来到 **Skills 技能库**。本仓库收录了用于增强 AI Agent（如 Google Antigravity / Claude / Cursor 等）的专业自动化工作流、音视频数据提取工具、产品分析框架及业务画像打分引擎。

---

## 仓库介绍

这是一个以 `SKILL.md` 为入口的个人 Agent Skill 仓库。每个目录描述一个明确工作流；支持 Agent Skills 的工具可按 Frontmatter 和触发条件发现、读取并执行它们。

当前仍在维护并推荐使用的能力包括 `product-manager`、`handoff`、`cooldown`、`khazix-writer`、`open-kimi-ppt`、`hyperframes` 视频制作系列（6 个 Skill）以及 `.agents/skills/` 下的基础工具。音视频采集、转写与婚恋评估 Skill 均为保留的历史能力，已停止维护（停止更新）。

## 快速开始

1. 选择需要的 Skill 目录，先完整阅读其中的 `SKILL.md`。
2. 仅在确认依赖、权限与适用边界后配置本地环境。
3. 涉及第三方平台内容时，先确认自己拥有必要授权，并遵守平台规则与适用法律。

## 维护状态

- **维护中：** `product-manager`、`handoff`、`cooldown`、`khazix-writer`、`open-kimi-ppt`、`hyperframes`、`hyperframes-cli`、`hyperframes-registry`、`media-use`、`reverse-any-video`、`style-sampling`、`.agents/skills/`（`web-access`、`find-skills`）。
- **停止维护（已停止更新，仅保留 Git 备份）：** `content-ingest`、`douyin-video-transcribe`、`xhs-video-transcribe`、`mate-matching-assessment`、`khazix-skills/aihot`（已从本地移除）。
- **本机已清理 / 卸载记录（不再本地保留）：**
  - **已停止更新 / 本机已卸载停用插件：** `flutter`（25 skills，本机无 Flutter/Dart 环境）、`android-cli-plugin`（4 skills，本机无 Android CLI 环境）。
  - **空目录残留已删除：** `codex-primary-runtime`（原 `~/.codex/skills/codex-primary-runtime` 空目录）。
  - **已禁用插件已卸载：** `chemistry`（14 skills）、`genomics`（18 skills）、`structural-biology`（16 skills）、`scientific-literature`（11 skills）、`firebase`（13 skills）、`science-overview`（1 skill）。
  - **重复实体已合并去重：** `hyperframes` 系列 6 个 Skill 在本机已合并为 `~/.agents/skills/` 单份实体，其余工具目录通过软链接引用。

---

## ⚠️ 必需凭证、API Key 与 CLI 授权提醒 (Credentials & Setup Checklist)

在使用本仓库中的自动化 Pipeline 及工具之前，请根据实际需求配置以下凭证与授权：

> [!IMPORTANT]
> **安全提醒**：所有真实的 API Secret、Token 和配置文件（如 `feishu.config.json`）切勿直接提交至 Git 仓库，建议通过本地环境变量或本地配置文件管理。

### 1. 飞书开放平台凭证 (Feishu Open Platform)
- **用于**：`content-ingest` 音视频转写总结后自动同步入库飞书多维表格。
- **如何配置**：
  1. 复制配置文件模板：
     ```bash
     cp content-ingest/scripts/feishu_scripts/feishu.config.example.json content-ingest/scripts/feishu_scripts/feishu.config.json
     ```
  2. 编辑 `feishu.config.json` 填入你的自建应用凭证：
     - `app_id`：应用 App ID（例如 `cli_xxxxxx`）
     - `app_secret`：应用 App Secret
     - `app_token`：飞书多维表格 Base Token
     - `table_id`：多维表格数据表 Table ID
  3. 或直接通过环境变量设置：
     ```bash
     export FEISHU_APP_ID="你的AppID"
     export FEISHU_APP_SECRET="你的AppSecret"
     ```
- **如何获取**：前往 [飞书开放平台开发者后台](https://open.feishu.cn/) 创建“自建应用”，开通“多维表格”读写权限并发布应用。

### 2. 火山引擎豆包 ASR 语音识别 API (Volcengine Doubao ASR)
- **用于**：`content-ingest`、`douyin-video-transcribe` 及 `xhs-video-transcribe` 中的音视频语音识别转文字。
- **如何配置**：设置本地环境变量：
  ```bash
  export VOLCENGINE_APP_KEY="你的火山引擎AppKey"
  export VOLCENGINE_ACCESS_KEY="你的火山引擎AccessKey"
  ```
- **如何获取**：前往 [火山引擎控制台](https://console.volcengine.com/) 注册账号，开通“豆包语音识别 / 语音技术”服务，在应用管理中创建凭证。

### 3. GitHub CLI (`gh`) 命令行授权
- **用于**：自动创建/管理 GitHub 仓库、Issue 或 Pull Request。
- **如何配置**：在本地终端运行授权登录命令：
  ```bash
  gh auth login
  ```
  按照提示选择 `GitHub.com` ➔ `HTTPS/SSH` ➔ 在浏览器中完成登录授权。

### 4. 平台登录态与 Cookie (抖音 / 小红书)
- **用于**：抓取并下载抖音、小红书平台的视频与帖子数据。
- **如何配置**：在本地 Google Chrome 浏览器中登录目标平台账号。运行爬虫收集脚本时，脚本会自动通过网页控制台或 Playwright 读取/生成 Cookie 快照（如 `douyin_cookies.json` / `xhs_cookies.json`）。如触发验证码或登录失效，只需在浏览器中重新登录一次即可。

---

## 目录结构索引 (Directory Overview)

```text
skills/
├── product-manager/             # [Skill] C 端产品经理全流程工作台（方法论+需求评估打分+12章PRD）
├── handoff/                     # [Skill] 跨设备 Git 项目进度交接工作流（HANDOFF.md）
├── cooldown/                    # [Skill] macOS 任务后自动化残留进程清理与降温
├── khazix-writer/               # [Skill] 通用中文创作与改稿工作流
├── open-kimi-ppt/               # [Skill] PPTD/PPTX 演示文稿生成、编辑与导出
├── hyperframes/                 # [Skill] HTML 转视频渲染与动效制作核心规范
├── hyperframes-cli/             # [Skill] HyperFrames CLI 脚手架、检查、预览与渲染
├── hyperframes-registry/        # [Skill] 450+ HyperFrames 可复用转场、字幕、图表组件库
├── media-use/                   # [Skill] 视频配乐、音效、图像、配音与调色素材处理
├── reverse-any-video/           # [Skill] 逆向复刻任意视频为可编辑 HyperFrames 工程
├── style-sampling/              # [Skill] 按成熟爆款风格采样制作新视频剧集
├── content-ingest/              # [Skill - 已停止更新] 跨平台音视频内容采集、转写、总结与飞书同步
├── xhs-video-transcribe/        # [Skill - 已停止更新] 小红书视频批量采集下载与豆包 ASR 语音转文本
├── douyin-video-transcribe/     # [Skill - 已停止更新] 抖音视频批量采集下载与豆包 ASR 语音转文本
├── mate-matching-assessment/    # [Skill - 已停止更新] 婚恋市场客观定位、择偶五维打分与匹配画像生成
└── .agents/skills/              # [系统级Skill] 通用基础技能库
    ├── web-access/              # 网页自动化访问、浏览器 CDP 代理与登录态保持
    └── find-skills/             # Agent 技能查找与动态扩展引擎
```

---

## Skill 完整清单与功能说明 (Skills Catalog)

### 1. `content-ingest` (音视频内容采集转写与总结入库，已停止维护)
- **核心功能**：音视频内容采集与全流程入库处理。包含抖音/小红书音视频采集、网页读取、语音识别（火山豆包 ASR 转文本）、智能内容总结、前/后置查重与分类隔离、以及飞书多维表格自动同步与入库。
- **入口文件**：[`content-ingest/SKILL.md`](./content-ingest/SKILL.md)
- **依赖说明**：需要配置飞书 App 凭证与火山引擎 ASR 凭证。
- **触发关键词**：`音视频采集`、`抓取新内容`、`下载转写写入飞书`、`内容入库流程`。

### 2. `product-manager` (产品经理工作台)
- **核心功能**：涵盖「发现问题 → 评估去留 → 落地文档」的三位一体 C 端 PM 工作流。包含三大部分：
  1. **需求决策框架与系统思维** (`references/01-需求决策框架与系统思维.md`)
  2. **五维量化评估打分引擎** (`references/02-需求评估打分引擎.md`)
  3. **12章标准 PRD 撰写模板** (`references/03-PRD撰写模板.md`)
- **入口文件**：[`product-manager/SKILL.md`](./product-manager/SKILL.md)
- **触发关键词**：`写PRD`、`需求评估`、`需求优先级打分`、`北极星指标`、`做不做这个功能`。

### 3. `xhs-video-transcribe` (小红书视频转文本，已停止维护)
- **核心功能**：批量采集小红书博主视频链接、下载视频文件、提取音频并使用火山引擎豆包流式 ASR 进行语音转文字。
- **入口文件**：[`xhs-video-transcribe/SKILL.md`](./xhs-video-transcribe/SKILL.md)
- **依赖说明**：需要本地 Chrome 登录小红书及火山引擎 ASR 凭证。
- **触发关键词**：`小红书视频转文字`、`下载小红书视频`、`小红书转写`。

### 4. `douyin-video-transcribe` (抖音视频转文本，已停止维护)
- **核心功能**：在授权范围内处理已获许可的视频，提取音频轨并调用豆包 ASR 输出带时间戳的转写文本。
- **入口文件**：[`douyin-video-transcribe/SKILL.md`](./douyin-video-transcribe/SKILL.md)
- **依赖说明**：需要本地 Chrome 登录抖音及火山引擎 ASR 凭证。
- **触发关键词**：`抖音视频转文字`、`下载抖音视频`、`抖音转写`。

### 5. `mate-matching-assessment` (择偶匹配评估，已停止维护)
- **核心功能**：基于婚恋市场供需建立的客观定位与评分模型。基于「知己/知他/知局」三维框架与男女差异化评分算法，输出竞争力定位及 Plan A/B 务实匹配方案。
- **入口文件**：[`mate-matching-assessment/SKILL.md`](./mate-matching-assessment/SKILL.md)
- **触发关键词**：`择偶定位`、`相亲匹配打分`、`两个人合适吗`、`择偶行情评估`、`相亲咨询`。

### 6. `.agents/skills` (系统级通用基础技能)
- **`web-access`**：基于 Playwright / Chrome DevTools Protocol (CDP) 的智能网页抓取、渲染与动态交互。
- **`find-skills`**：自动识别用户意图并寻找/安装合适的 Agent 技能。

---

## 环境与系统依赖准备 (Prerequisites)

大部分音视频处理与爬虫 Skill 需要本地运行环境，请确保配置好以下依赖：

```bash
# 1. 基础环境
node --version       # >= 18
python3 --version    # >= 3.8

# 2. 音频与流媒体处理工具
ffmpeg -version      # 确保 ffmpeg 存在于系统 PATH 中 (Mac用户可使用 brew install ffmpeg)

# 3. 浏览器自动化环境
/Applications/Google\ Chrome.app/Contents/MacOS/Google\ Chrome --version
```

---

## 使用指南 (How to Use)

本仓库符合标准 Agent Skill Frontmatter 格式。当你在支持 Agent Skills 的 AI 工具中加载本目录时：
1. Agent 会自动读取各子目录中的 `SKILL.md` 配置。
2. 当你在对话中提及相关需求或触发词时，Agent 将自动调用对应的技能和 SOP 指引。

---

## 版权、来源与平台使用边界

视频相关 Skill 仅应用于你拥有权利、已取得授权，或法律和平台规则明确允许处理的内容。执行时应保留原作者、原始链接、发布时间和授权/使用依据；不得规避付费墙、访问控制、反爬或其他技术保护措施，也不得将原视频、音频、完整转写或可替代原内容的材料再分发。请持续遵守适用法律及抖音、小红书等平台的最新规则；本仓库不构成法律意见。
