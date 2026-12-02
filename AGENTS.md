# 空荧后厨 · AI 协作指南

适用于整个仓库。子目录有 `AGENTS.md` 时，以更具体的约定为准。修改代码前先核对基线，再读下列开发约定、AI 页面句柄文档和目标目录的现有实现。

## 实施前核对 Git 基线

1. 运行 `git status --short --branch`。目标使用开发者指定的远端分支，默认取当前分支的上游 `@{upstream}`。
2. 运行 `git fetch --no-tags <远端> refs/heads/<分支>`，成功后立即用 `git rev-list --left-right --count HEAD...FETCH_HEAD` 核对领先、落后数。
3. 两端提交不同时，报告双方分支名、短提交号和领先、落后数，等开发者确认基线再改文件或更新分支。无法确定或抓取目标时，说明远端 HEAD 尚未验证并等待确认。开发者已明确指定实施基线时，沿用该确认。

## 按任务查阅

- 项目介绍、环境配置与本地预览见 [README](./README.md)。只用 pnpm，脚本及版本要求见 [package.json](./package.json)。
- 架构文档和仍待实施的方案见[文档索引](./docs/README.md)。计划落地后，将实际行为和设计约束归入 `docs/architecture/`，尚未完成的工作继续保留在计划中。
- 开发边界、生成文件与测试范围见[开发约定](./docs/development.md)。变更桥接能力时同步更新 [AI 页面句柄文档](./docs/ai-bridge.md) 和[桥接测试](./tests/ai/)。

## 提交

按开发约定完成检查后，核对工作区和暂存区，仅提交本次任务改动。默认在当前分支创建本地提交，再向开发者回复。提交信息使用 `type(scope): emoji 中文说明`，详见 [Git 提交信息规范](./.trae/rules/git-commit-message.md)。开发者指定提交安排时从其要求，推送需另行授权。
