# Skills 技能库与自动化工作流指南 (Agent Skills Repository)

欢迎来到 **Skills 技能库**。本仓库收录了用于增强 AI Agent（如 Google Antigravity / Claude / Cursor 等）的专业自动化工作流、音视频数据提取工具、产品分析框架及业务画像打分引擎。

---

## 目录结构索引 (Directory Overview)

```text
skills/
├── matchus-p1-content-ingest/   # [Skill] MatchUs P1 跨平台自动化音视频内容入库全流程系统
├── product-manager/             # [Skill] C 端产品经理全流程工作台（方法论+需求评估打分+12章PRD）
├── xhs-video-transcribe/        # [Skill] 小红书视频批量采集下载与豆包 ASR 语音转文本 Pipeline
├── douyin-video-transcribe/     # [Skill] 抖音视频批量采集下载与豆包 ASR 语音转文本 Pipeline
├── mate-matching-assessment/    # [Skill] 婚恋市场客观定位、择偶五维打分与匹配画像生成引擎 (MatchUs/麦麦)
├── khazix-skills/               # [Skill集] 内置通用扩展工具包 (热点/高价值分析/写作/代码洁癖/存储分析)
└── .agents/skills/              # [系统级Skill] 通用基础技能库
    ├── web-access/              # 网页自动化访问、浏览器 CDP 代理与登录态保持
    └── find-skills/             # Agent 技能查找与动态扩展引擎
```

---

## Skill 完整清单与功能说明 (Skills Catalog)

### 1. `matchus-p1-content-ingest` (MatchUs P1 内容入库全流程)
- **核心功能**：MatchUs P1 自动化音视频内容入库及全流程处理。包含抖音/小红书音视频采集、网页读取、语音识别（火山豆包 ASR 转文本）、智能内容总结、前/后置查重与分类隔离、以及飞书多维表格自动同步与入库。
- **入口文件**：[`matchus-p1-content-ingest/SKILL.md`](./matchus-p1-content-ingest/SKILL.md)
- **触发关键词**：`跑 P1`、`补抓新内容`、`下载转写写入飞书`、`入库流程`。

### 2. `product-manager` (产品经理工作台)
- **核心功能**：涵盖「发现问题 → 评估去留 → 落地文档」的三位一体 C 端 PM 工作流。包含三大部分：
  1. **需求决策框架与系统思维** (`references/01-需求决策框架与系统思维.md`)
  2. **五维量化评估打分引擎** (`references/02-需求评估打分引擎.md`)
  3. **12章标准 PRD 撰写模板** (`references/03-PRD撰写模板.md`)
- **入口文件**：[`product-manager/SKILL.md`](./product-manager/SKILL.md)
- **触发关键词**：`写PRD`、`需求评估`、`需求优先级打分`、`北极星指标`、`做不做这个功能`。

### 3. `xhs-video-transcribe` (小红书视频转文本)
- **核心功能**：批量采集小红书博主视频链接、下载视频文件、提取音频并使用火山引擎豆包流式 ASR 进行语音转文字。
- **入口文件**：[`xhs-video-transcribe/SKILL.md`](./xhs-video-transcribe/SKILL.md)
- **触发关键词**：`小红书视频转文字`、`下载小红书视频`、`小红书转写`。

### 4. `douyin-video-transcribe` (抖音视频转文本)
- **核心功能**：批量抓取抖音博主视频、视频无水印/直接下载、提取音频轨并调用豆包 ASR 输出带时间戳的完整字幕与文案文本。
- **入口文件**：[`douyin-video-transcribe/SKILL.md`](./douyin-video-transcribe/SKILL.md)
- **触发关键词**：`抖音视频转文字`、`下载抖音视频`、`抖音转写`。

### 5. `mate-matching-assessment` (择偶匹配评估)
- **核心功能**：基于婚恋市场供需建立的客观定位与评分模型（MatchUs / 麦麦匹配内核）。基于「知己/知他/知局」三维框架与男女差异化评分算法，输出竞争力定位及 Plan A/B 务实匹配方案。
- **入口文件**：[`mate-matching-assessment/SKILL.md`](./mate-matching-assessment/SKILL.md)
- **触发关键词**：`择偶定位`、`相亲匹配打分`、`两个人合适吗`、`择偶行情评估`、`相亲咨询`。

### 6. `khazix-skills` (通用扩展工具技能包)
包含 6 个独立通用 Skill：
- **`aihot`**：全网 AI 动态与科技热点资讯聚合。
- **`hv-analysis`**：高价值客户画像与核心痛点深入分析。
- **`khazix-writer`**：公众号及爆款营销文案生成。
- **`leader`**：项目 Leader 视角的目标拆解与团队决策。
- **`neat-freak`**：代码库清理、格式化与冗余文件整理。
- **`storage-analyzer`**：系统磁盘空间与大文件使用分析。

### 7. `.agents/skills` (系统级通用基础技能)
- **`web-access`**：基于 Playwright / Chrome DevTools Protocol (CDP) 的智能网页抓取、渲染与动态交互。
- **`find-skills`**：自动识别用户意图并寻找/安装合适的 Agent 技能。

---

## 环境与依赖准备 (Prerequisites)

大部分音视频处理与爬虫 Skill 需要本地运行环境，请确保配置好以下依赖：

```bash
# 1. 基础环境
node --version       # >= 18
python3 --version    # >= 3.8

# 2. 音频与流媒体处理工具
ffmpeg -version      # 确保 ffmpeg 存在于系统 PATH 中

# 3. 浏览器自动化环境
/Applications/Google\ Chrome.app/Contents/MacOS/Google\ Chrome --version
```

---

## 使用指南 (How to Use)

本仓库符合标准 Agent Skill Frontmatter 格式。当你在支持 Agent Skills 的 AI 工具中加载本目录时：
1. Agent 会自动读取各子目录中的 `SKILL.md` 配置。
2. 当你在对话中提及相关需求或触发词时，Agent 将自动调用对应的技能和 SOP 指引。
