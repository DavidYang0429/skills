# P1 Feishu CLI

当前目录是分发版，只保留 `feishu.config.example.json` 作为模板。

## 1. 初始化本地配置

```bash
node scripts/feishu_scripts/p1-feishu-cli.mjs init
```

这会创建 `feishu.config.json`。该文件已被 `.gitignore` 忽略，不应提交。

## 2. 填写配置

```json
{
  "app_id": "cli_xxx",
  "app_secret": "xxx",
  "app_token": "base_xxx",
  "table_id": "tblxxx",
  "max_records": 5000
}
```

字段来源：

- `app_id` / `app_secret`：飞书开放平台自建应用。
- `app_token`：多维表格 token。
- `table_id`：目标数据表 ID。

示例配置：

```json
{
  "app_id": "cli_xxx",
  "app_token": "base_xxx",
  "table_id": "tblxxx",
  "max_records": 5000
}
```

`app_secret` 只保存在本地 `feishu.config.json`，不要复制到文档、聊天记录或版本库。

## 3. 检查连接

```bash
node scripts/feishu_scripts/p1-feishu-cli.mjs check
```

成功时会输出：

```json
{
  "ok": true,
  "app_token": "...",
  "table_id": "...",
  "scanned_fields": 0,
  "scanned_records": 0
}
```

## 4. 检查 / 创建 SOP 表

正式写入前必须先检查目标表是否符合 P1 SOP：

```bash
node scripts/feishu_scripts/p1-feishu-cli.mjs schema-check
```

通过条件：

- 首列是 `素材索引`
- 字段刚好是 P1 16 个精简字段
- `选题库分类` 是 link 字段，并指向分类字典表
- `选题库目的` 是 link 字段，并指向目的字典表
- 表内没有 `样本ID`、`视频ID`、`发布时间`、`抓取时间`、`处理状态`、`失败原因` 等本地字段

如果需要新建一张符合 SOP 的表：

```bash
node scripts/feishu_scripts/p1-feishu-cli.mjs create-sop-table --name 原始素材-P1结构化-SOP
```

注意：`create-sop-table` 会创建新表，不会删除或修改旧表。旧表、探测表、错索引表需要人工确认后再处理。

## 5. 测试写入

先 dry run：

```bash
node scripts/feishu_scripts/p1-feishu-cli.mjs upsert --input scripts/feishu_scripts/sample-p1-record.json --dry-run
```

确认输出 `create` 或 `update` 后正式写入：

```bash
node scripts/feishu_scripts/p1-feishu-cli.mjs upsert --input scripts/feishu_scripts/sample-p1-record.json
```

正式写入前必须先做字段完整性闸门：只要本轮目标写入字段有字段没读到、缺少数据、来源不清或只能靠猜测/占位填充，就不准执行正式 upsert；执行者必须主动补查平台页面、账号主页、分享页、评论区、转写文本、本地视频/音频、ASR raw JSON 或已有记录，找齐后再写入。除非用户明确批准本轮不写该字段，否则不能把缺字段样本先写入表格。

禁止屏幕手填：P1 入库只能通过本 CLI / 飞书 API / P1 入库机器人执行。若 `check`、`dry-run` 或正式 `upsert` 失败，立即停止并记录报错，告知用户失败原因和需要修复的配置/权限/字段问题；不得改用浏览器界面或多维表格 UI 手动填写。

`upsert` 会自动执行 SOP 表结构校验；目标表不符合 16 字段、首列不是 `素材索引`、或字典 link 不正确时，写入会直接失败。

## 6. 飞书只写入 16 个字段

CLI 写入飞书时只传以下 16 个字段：

| 字段 | 说明 |
|------|------|
| 素材索引 | 自动生成：`平台｜账号名｜内容短标题` |
| 平台 | 抖音 / 小红书 / Rednote / 其他 |
| 账号名 | 页面展示账号名 |
| 视频链接 | 原始链接，同时用于查重 |
| 视频标题 | 页面标题或正文 |
| 点赞数 | 页面公开数据 |
| 评论数 | 页面公开数据 |
| 收藏数 | 页面公开数据 |
| 转发数 | 页面公开数据 |
| 视频时长 | **单位分钟**，保留 1 位小数 |
| 视频主要内容总结 | 基于转写文本 |
| 转写文本 | ASR 完整文本 |
| Hook文本 | ASR 转写原文前 5 秒（或前 2 句），不经 LLM 改写 |
| 选题库分类 | link -> 分类字典 |
| 选题库目的 | link -> 目的字典 |
| 是否进入选题池 | 是 / 否 / 待复核 |

其余所有字段（视频ID、发布时间、处理状态、失败记录等）保存在本地 `local-records/{内容ID}.json`，不写入飞书。

## 7. 幂等规则

CLI 会在写入前自动补齐：

- `素材索引`：生成 `平台｜账号名｜内容短标题`；内容短标题优先取 `视频标题`，没有标题时依次取 `Hook文本`、`视频主要内容总结`、`转写文本`。

脚本内部会临时派生去重 key，例如 `平台-视频ID` 或 `平台-url-链接hash`，但不会把 `样本ID` 或 `视频ID` 写入飞书。

CLI 会先拉取已有记录，并按以下顺序判断是否已有：

1. `平台 + 视频链接`
2. `视频链接`

命中则更新，不命中则新增。

注意：`素材索引` 只用于人工扫表，不作为幂等主键；飞书中不建 `样本ID` 或 `视频ID` 字段。

## 8. 字典字段写入规则

以下两个字段现在以飞书 link 字段为准，并按真实字段类型自动转换后写入：

- `选题库分类`
- `选题库目的`

脚本会先读取飞书表字段元数据，再决定写法：

- 如果 `选题库分类` 是 link 字段，先查分类字典表，把名称解析成 record_id 数组后写入
- 如果 `选题库目的` 是 link 字段，先查目的字典表，把名称解析成 record_id 数组后写入
- 如果旧表仍是文本/单选/多选字段，脚本会保留兼容写法，但正式表不应继续用 select 枚举

同时会在写入前校验这两个字段的枚举值，避免把非标准字典值写进库里。

link 写入需要配置字典表：

- `category_table_id` / `FEISHU_CATEGORY_TABLE_ID`：分类字典表 ID
- `purpose_table_id` / `FEISHU_PURPOSE_TABLE_ID`：目的字典表 ID
- `dictionary_name_field` / `FEISHU_DICTIONARY_NAME_FIELD`：字典主键字段名，默认 `名称`

## 9. 视频时长写入规则

视频时长以**分钟**为单位写入飞书，保留 1 位小数。

脚本规则：

- 如果输入 JSON 已有 `视频时长`（秒），脚本会自动除以 60 转换为分钟后写入。
- 如果缺少 `视频时长`，脚本会读取 `本地视频路径`，用 ffprobe 提取视频总时长（秒），再除以 60 转换为分钟。
- 相对路径按输入 JSON 所在目录解析。
- 如果没有 `本地视频路径`、文件不存在、ffprobe 不可用或提取失败，脚本会报错并跳过该字段写入，在本地 JSON 中标记 `待补跑`。

可通过 `ffprobe_path` / `FEISHU_FFPROBE_PATH` 指定 ffprobe 路径；未配置时脚本会依次尝试 `~/miniconda3/bin/ffprobe`、Homebrew 常见路径和 PATH 里的 `ffprobe`。

## 10. 当前验证结果

已完成：

1. `node scripts/feishu_scripts/p1-feishu-cli.mjs check`
2. `node scripts/feishu_scripts/p1-feishu-cli.mjs upsert --input scripts/feishu_scripts/sample-p1-record.json --dry-run`
3. `node scripts/feishu_scripts/p1-feishu-cli.mjs upsert --input scripts/feishu_scripts/sample-p1-record.json`
4. 重复执行 `upsert`，确认同一条样例记录会更新而不是重复新增。

## 11. 分享前处理

对外分发整个 skill 时，不要附带以下本地配置文件：

- `scripts/feishu_scripts/feishu.config.json`
- `scripts/feishu_scripts/feishu.config.dachao-latest10.json`

保留 [feishu.config.example.json](./feishu.config.example.json) 即可，让对方在自己的环境里重新填写凭证。
