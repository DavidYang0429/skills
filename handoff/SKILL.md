---
name: handoff
description: Cross-device project handoff workflow via Git. Use when wrapping up work on one machine (e.g., "收工", "交接", "handoff", "save progress for another computer") to write HANDOFF.md, or when resuming on another machine (e.g., "继续上次的活", "读交接文档", "resume handoff") to restore context cleanly.
---

# Cross-Device Handoff (`handoff`)

用于 Windows 与 Mac 之间通过 Git 私有仓库（GitHub / Gitee / Gitea）无缝接力项目进度。交接文件固定为项目根目录下的 `HANDOFF.md`。

## 模式一：收工存档（离开当前电脑前）

当用户说“收工”、“交接”、“我要换电脑了”、“写交接文档”等时执行：

1. **核查 Git 状态**：
   - 运行 `git status -sb` 与 `git branch -vv`（如存在远端主干，顺带核对与 `origin/main` 的领先/落后关系），确认当前分支与未提交改动。
   - 若存在未推送或未提交的修改，在交接文档中明确标注。
2. **生成/更新项目根目录 `HANDOFF.md`**：
   - 覆盖写入最新状态，保持高信息浓度，格式如下：
     ```markdown
     # Project Handoff

     - **更新时间**：YYYY-MM-DD HH:mm
     - **当前分支**：`<branch>`（与远端关系：如 ahead 1 / synced）
     - **工作区状态**：干净 / 有未提交改动（列出关键文件）

     ## 1. 当前核心目标
     （一句话说清当前正在推进的需求或问题）

     ## 2. 已完成
     - [x] ...

     ## 3. 未完成 & 下一步第一件事
     - [ ] **立即执行**：（换到另一台电脑后最先要做的具体动作）
     - [ ] ...

     ## 4. 关键决策与已否决方案（防踩坑）
     - 决定了什么 / 否决了什么及原因（避免换端后新对话重复走弯路）

     ## 5. 环境与临时注意事项
     - 新增的环境变量、依赖安装命令、本地服务启动方式等
     ```
3. **提示推送（不擅自强推）**：
   - 告知用户 `HANDOFF.md` 已更新，给出可直接复制执行的 `git add` / `git commit` / `git push` 命令；仅在用户明确要求“帮我提交并推送”时才执行提交。

---

## 模式二：开机读档（换到另一台电脑后）

当用户说“继续上次的活”、“读交接文档”、“从 HANDOFF 继续”等时执行：

1. **拉取与核对状态**：
   - 检查项目根目录是否存在 `HANDOFF.md`；若本地尚未拉取最新代码，先提醒或执行 `git pull`（视用户授权）。
   - 并行读取 `HANDOFF.md`、执行 `git status -sb` 与 `git log -n 5 --oneline`。
2. **快速汇报并开干**：
   - 用 3-5 句话向用户确认：当前分支、上次停在哪里、下一步第一件事是什么、环境是否有额外依赖要装。
   - 确认无误后直接按 `HANDOFF.md` 中的“下一步第一件事”推进。
