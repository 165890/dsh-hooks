# dsh-safety-hooks

> 面向 DeepSeek Harness (DSH) 的第三方开源声明式生命周期 Hooks 引擎：支持 **PreToolUse**（高危命令拦截/敏感文件审批）、**PostToolUse**（改后即时校验与结果回灌）与 **Stop**（回合结束门禁），内置安全防线、审计日志、Dry-Run 模拟测试器与项目级 `.dsh/hooks.json`。

Declarative lifecycle hooks engine for DeepSeek Harness: **PreToolUse**, **PostToolUse**, and **Stop** hooks with built-in safety rules, workspace `.dsh/hooks.json` support, persistent audit log, and a dry-run tester.

---

## 安装 / Install

### 方式 1：npm 包名直装（推荐，支持中国大陆镜像源免代理秒装）

在 DeepSeek Harness 打开 **插件 → + 添加插件**，输入包名点 **安装** 并重启 DSH：

```text
dsh-safety-hooks
```

### 方式 2：GitHub 仓库直装

```text
https://github.com/165890/dsh-hooks
```

安装完成后进入 **设置 → 生命周期 Hooks** 即可开关内置防线、添加自定义规则或使用快速模板。

---

## 核心能力 / Features

- **PreToolUse** (`tools/pre-execute`)：在工具执行前拦截（`deny`）或触发人工审批（`ask`）。
  - 内置 **高危命令防线**：拦截 `rm -rf /`、`Remove-Item -Recurse -Force`、`git push --force`、`git reset --hard`、`git clean -fd` 等破坏性命令（即使开启全局免审批也有效）。
  - 内置 **敏感凭据保护**：修改 `.env`、`.credentials.yaml`、`*.pem`、`id_rsa` 等敏感文件前强制触发人工确认（`ask`）。
- **PostToolUse** (`tools/post-execute`)：文件改动或命令执行后自动跑校验（内置支持 JS/MJS/CJS CJS/ESM 自适应语法校验、Python `py_compile`、JSON 格式校验），失败直接阻断并回灌报错给模型修复。
- **Stop** (`agent/turn-stopping`)：回合结束前执行门禁命令（受单回合 `maxStopBlocks` 上限保护）。
- **项目级 `.dsh/hooks.json`**：支持工作区自定义规则，并提供安全开关 `allowProjectCommands`（关闭时仅允许声明式规则拦截，禁止执行项目自带 Shell 命令）。
- **Dry-Run 模拟测试器 & 审计日志**：设置页支持不执行真实命令直接测试规则命中，最近 50 条触发记录持久化保存在 `~/.dsh/dsh-hooks.audit.json`。

---

## 项目级配置示例 / Workspace `.dsh/hooks.json`

```json
{
  "hooks": [
    {
      "name": "Block editing lockfiles",
      "event": "PreToolUse",
      "matcher": "write|write_file|edit|edit_file",
      "pathGlob": "**/pnpm-lock.yaml,**/package-lock.json",
      "type": "rule",
      "action": "deny",
      "reason": "请通过包管理器更新锁文件，禁止直接编辑。"
    }
  ]
}
```

---

## 自定义命令 Hook 契约 / Command Hook Stdin & Env Contract

每次执行 `type: "command"` 的 Hook 时，引擎都会向子进程注入以下上下文：
- **标准输入 (`stdin`)**：单行 JSON，包含 `event`、`hookId`、`hookName`、`toolName`、`filePath`、`command`、`arguments`、`cwd`、`sessionId`、`isSubagent`（`PostToolUse` 另含 `isError`）。
- **环境变量**：`DSH_HOOK_EVENT`、`DSH_HOOK_ID`、`DSH_TOOL_NAME`、`DSH_FILE_PATH`、`DSH_CWD`、`DSH_SESSION_ID`。
- **退出码与结构化响应**：退出码 `2` 或 stdout 输出 JSON `{"decision":"deny"|"ask","reason":"..."}` 即可精确拦截或触发人工审批。

---

## 卸载 / Uninstall

在 **插件** 页卸载 `dsh-safety-hooks` 即可；如需清理配置与审计日志，可手动删除 `~/.dsh/dsh-hooks.json` 和 `~/.dsh/dsh-hooks.audit.json`。

---

## 声明 / Disclaimer

本项目为面向 DeepSeek Harness 的独立第三方社区开源插件（MIT License），与 DeepSeek 官方无从属或背书关系。
