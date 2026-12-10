/**
 * dsh-hooks — Client half.
 * Settings section (`id: 'hooks'`, `order: 31`) using `--dsw-alias-*` tokens only.
 */

window.__ModuleLoader__.load({
  id: 'dsh-safety-hooks',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useState } = React

    const STATE_ROUTE = '/api/dsh-hooks/state'

    const EMPTY_DRAFT = {
      name: '',
      event: 'PreToolUse',
      matcher: 'bash|pwsh|powershell',
      pathGlob: '',
      argPattern: '',
      type: 'rule',
      action: 'deny',
      reason: '',
      command: '',
      blockOnFail: true,
      timeoutSec: 30,
    }

    const CLIENT_TEMPLATES = [
      {
        id: 'post-npm-test',
        event: 'PostToolUse',
        matcher: 'write|write_file|edit|edit_file|str_replace_editor|apply_patch|fs_write',
        pathGlob: '**/*.js,**/*.mjs,**/*.ts,**/*.tsx',
        argPattern: '',
        type: 'command',
        action: 'deny',
        reason: '',
        command: 'npm test',
        blockOnFail: true,
        timeoutSec: 60,
      },
      {
        id: 'stop-tsc',
        event: 'Stop',
        matcher: '',
        pathGlob: '',
        argPattern: '',
        type: 'command',
        action: 'deny',
        reason: '',
        command: 'npx tsc --noEmit',
        blockOnFail: true,
        timeoutSec: 60,
      },
      {
        id: 'pre-protect-dir',
        event: 'PreToolUse',
        matcher: 'write|write_file|edit|edit_file|str_replace_editor|apply_patch|fs_write',
        pathGlob: '**/config/**,**/.dsh/**',
        argPattern: '',
        type: 'rule',
        action: 'ask',
        reason: '正在修改受保护的配置目录，请人工确认。',
        command: '',
        blockOnFail: false,
        timeoutSec: 30,
      },
    ]

    function detectLanguage() {
      const values = []
      try {
        const lang = document.documentElement.getAttribute('lang')
        if (typeof lang === 'string' && lang !== '') values.push(lang)
      } catch {
        // Ignore
      }
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.language === 'string') values.push(navigator.language)
      } catch {
        // Ignore
      }
      return values.join(',').toLowerCase().includes('zh') ? 'zh' : 'en'
    }

    const COPY = {
      zh: {
        navLabel: '生命周期 Hooks',
        title: '生命周期 Hooks 引擎',
        lead: '声明式生命周期 Hooks 引擎：在工具执行前拦截或审批（PreToolUse）、改动后自动跑校验并回灌结果（PostToolUse）、回合结束前把关（Stop）。支持读取项目目录 .dsh/hooks.json。',
        masterTitle: '启用生命周期 Hooks',
        masterHint: '开启后所有内置防线、自定义 Hook 与项目级 .dsh/hooks.json 将自动生效。',
        projectHooksTitle: '允许加载项目级 .dsh/hooks.json',
        projectHooksHint: '自动读取当前工作区下的 .dsh/hooks.json（如有）。',
        projectCmdsTitle: '允许项目级 Hook 执行本地 Shell 命令',
        projectCmdsHint: '安全开关：关闭后仅允许项目级规则拦截，禁止执行项目自带的 Shell 命令 Hook。',
        maxStopBlocks: 'Stop Hook 单回合最大拦回次数',
        builtinsTitle: '内置安全与质量防线',
        builtinDangerTitle: '高危命令防线',
        builtinDangerHint: '拦截 rm -rf /、Remove-Item -Recurse -Force、git push --force、git reset --hard、git clean -fd 等破坏性命令。',
        builtinSecretTitle: '敏感凭据文件保护',
        builtinSecretHint: '修改 .env、.credentials.yaml、*.pem、id_rsa 等敏感文件前触发人工确认（ask）。',
        builtinJsTitle: 'JS/MJS/CJS 改动即时语法校验',
        builtinJsHint: '写入或编辑 JS 文件后自动运行 node --check，语法报错直接退回修复。',
        builtinPyTitle: 'Python 改动即时语法校验',
        builtinPyHint: '写入或编辑 .py 文件后自动运行 python -m py_compile，语法报错直接退回修复。',
        builtinJsonTitle: 'JSON 改动即时格式校验',
        builtinJsonHint: '写入或编辑 .json 文件后自动校验 JSON.parse，格式损坏直接退回修复。',
        customTitle: '自定义 Hook 规则',
        addHook: '+ 新增 Hook',
        cancelAdd: '取消',
        saveHook: '保存 Hook',
        editHook: '编辑',
        deleteHook: '删除',
        emptyHooks: '暂无自定义 Hook，可直接点下方预设模板或右上角「+ 新增 Hook」创建。',
        tplLabel: '快速模板：',
        tplPostTest: '+ 改后跑 npm test',
        tplStopTsc: '+ 收尾前 tsc 检查',
        tplProtectDir: '+ 保护 config 目录',
        fieldName: '名称',
        fieldEvent: '生命周期事件',
        fieldMatcher: '工具匹配器（正则或 * 通配，Stop 留空）',
        fieldPathGlob: '文件路径 Glob（可选，如 **/*.ts）',
        fieldArgPattern: '参数/命令正则（可选）',
        fieldType: '执行方式',
        typeRule: '规则拦截（零进程开销）',
        typeCommand: 'Shell 命令（支持 {{file}} / {{tool}} / {{cwd}}）',
        fieldAction: '规则动作',
        actionDeny: '直接拒绝（deny）',
        actionAsk: '弹窗审批（ask）',
        fieldReason: '拦截提示词 / 原因',
        fieldCommand: 'Shell 命令',
        fieldBlockOnFail: '命令失败（非 0 退出）时阻断并要求修复',
        fieldTimeout: '超时（秒）',
        testerTitle: '模拟测试器（Dry-Run）',
        testerHint: '输入事件、工具名与命令/路径，立即验证会命中哪条 Hook（默认不执行真实命令）。',
        testerEvent: '事件',
        testerTool: '工具名',
        testerArg: '命令或文件路径',
        testerRun: '测试匹配',
        testerResult: (decision, count) => `模拟结果：${decision}（命中 ${count} 条 Hook）`,
        auditTitle: '最近触发审计日志',
        auditClear: '清空日志',
        auditEmpty: '暂无触发记录。',
        loading: '正在读取 Hooks 配置…',
        loadFailed: (d) => `配置读取失败：${d}`,
        saveFailed: (d) => `保存失败：${d}`,
        retry: '重试',
        saved: '已保存',
      },
      en: {
        navLabel: 'Lifecycle Hooks',
        title: 'Lifecycle Hooks Engine',
        lead: 'Declarative lifecycle hooks engine: intercept or ask before tool calls (PreToolUse), validate and feed back after edits (PostToolUse), and gate turn completion (Stop). Supports workspace .dsh/hooks.json.',
        masterTitle: 'Enable Lifecycle Hooks',
        masterHint: 'Applies built-in safety rules, custom hooks, and workspace .dsh/hooks.json.',
        projectHooksTitle: 'Allow workspace .dsh/hooks.json',
        projectHooksHint: 'Automatically loads .dsh/hooks.json from the active working directory.',
        projectCmdsTitle: 'Allow shell command hooks from workspace',
        projectCmdsHint: 'Safety switch: when off, workspace hooks can only use declarative rules.',
        maxStopBlocks: 'Max Stop hook blocks per turn',
        builtinsTitle: 'Built-in Safety & Quality Guardrails',
        builtinDangerTitle: 'Dangerous command shield',
        builtinDangerHint: 'Blocks rm -rf /, Remove-Item -Recurse -Force, git push --force, git reset --hard, git clean -fd, etc.',
        builtinSecretTitle: 'Sensitive credential protection',
        builtinSecretHint: 'Requires approval (ask) before modifying .env, .credentials.yaml, *.pem, or SSH keys.',
        builtinJsTitle: 'Instant JS/MJS/CJS syntax check',
        builtinJsHint: 'Runs node --check after editing JS files and blocks on syntax errors.',
        builtinPyTitle: 'Instant Python syntax check',
        builtinPyHint: 'Runs python -m py_compile after editing .py files and blocks on syntax errors.',
        builtinJsonTitle: 'Instant JSON format check',
        builtinJsonHint: 'Validates JSON.parse after editing .json files and blocks on malformed JSON.',
        customTitle: 'Custom Hooks',
        addHook: '+ Add Hook',
        cancelAdd: 'Cancel',
        saveHook: 'Save Hook',
        editHook: 'Edit',
        deleteHook: 'Delete',
        emptyHooks: 'No custom hooks yet. Use a quick template below or click "+ Add Hook".',
        tplLabel: 'Templates:',
        tplPostTest: '+ npm test on edit',
        tplStopTsc: '+ tsc before stop',
        tplProtectDir: '+ Protect config/',
        fieldName: 'Name',
        fieldEvent: 'Lifecycle Event',
        fieldMatcher: 'Tool Matcher (regex or * glob)',
        fieldPathGlob: 'File Path Glob (optional, e.g. **/*.ts)',
        fieldArgPattern: 'Argument / Command Regex (optional)',
        fieldType: 'Execution Type',
        typeRule: 'Declarative Rule (zero overhead)',
        typeCommand: 'Shell Command ({{file}}, {{tool}}, {{cwd}})',
        fieldAction: 'Rule Action',
        actionDeny: 'Deny',
        actionAsk: 'Ask approval',
        fieldReason: 'Message / Reason',
        fieldCommand: 'Shell Command',
        fieldBlockOnFail: 'Block on non-zero exit code',
        fieldTimeout: 'Timeout (sec)',
        testerTitle: 'Dry-Run Matcher Tester',
        testerHint: 'Test which hooks match a synthetic tool call without executing shell commands.',
        testerEvent: 'Event',
        testerTool: 'Tool name',
        testerArg: 'Command or file path',
        testerRun: 'Run Test',
        testerResult: (decision, count) => `Result: ${decision} (${count} hook(s) matched)`,
        auditTitle: 'Recent Audit Log',
        auditClear: 'Clear',
        auditEmpty: 'No hook triggers recorded yet.',
        loading: 'Loading Hooks configuration…',
        loadFailed: (d) => `Failed to load: ${d}`,
        saveFailed: (d) => `Save failed: ${d}`,
        retry: 'Retry',
        saved: 'Saved',
      },
    }

    let language = detectLanguage()
    let text = COPY[language]
    const localeListeners = new Set()

    function adoptLanguage(next) {
      if (next === language) return
      language = next
      text = COPY[language]
      for (const l of localeListeners) l()
    }

    function useLocale() {
      const [, bump] = useState(0)
      useEffect(() => {
        const fn = () => bump((v) => v + 1)
        localeListeners.add(fn)
        return () => localeListeners.delete(fn)
      }, [])
      return text
    }

    function formatClock(ts) {
      if (!Number.isFinite(ts)) return ''
      try {
        return new Intl.DateTimeFormat(language === 'zh' ? 'zh-CN' : 'en-US', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        }).format(new Date(ts))
      } catch {
        return ''
      }
    }

    async function postState(payload) {
      const res = await fetch(STATE_ROUTE, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const body = await res.json()
      if (body?.ok !== true) throw new Error(body?.error?.code ?? 'request-failed')
      return body.value
    }

    function Switch(props) {
      const { checked, disabled, label, onChange } = props
      return h('button', {
        type: 'button',
        role: 'switch',
        'aria-checked': checked ? 'true' : 'false',
        'aria-label': label,
        className: 'dshk-switch',
        'data-on': checked ? 'true' : 'false',
        disabled: disabled === true,
        onClick: () => { if (disabled !== true) onChange(!checked) },
      })
    }

    function HooksPage() {
      const T = useLocale()
      const [snapshot, setSnapshot] = useState(null)
      const [loadError, setLoadError] = useState('')
      const [statusMsg, setStatusMsg] = useState('')
      const [showForm, setShowForm] = useState(false)
      const [editingId, setEditingId] = useState(null)
      const [draft, setDraft] = useState({ ...EMPTY_DRAFT })
      const [testTool, setTestTool] = useState('bash')
      const [testEvent, setTestEvent] = useState('PreToolUse')
      const [testArg, setTestArg] = useState('rm -rf /')
      const [testResult, setTestResult] = useState(null)

      const load = useCallback(async () => {
        try {
          setLoadError('')
          const val = await postState({ op: 'read' })
          setSnapshot(val)
        } catch (err) {
          setLoadError(String(err?.message ?? err))
        }
      }, [])

      useEffect(() => { void load() }, [load])

      const savePatch = async (patch) => {
        try {
          const val = await postState({ op: 'save', patch })
          setSnapshot(val)
          setStatusMsg(T.saved)
        } catch (err) {
          setStatusMsg(T.saveFailed(String(err?.message ?? err)))
        }
      }

      const runDryTest = async () => {
        try {
          const isShell = /^(?:bash|pwsh|powershell|shell|run_command|terminal)$/i.test(testTool.trim())
          const args = isShell ? { command: testArg } : { path: testArg }
          const val = await postState({ op: 'test', event: testEvent, toolName: testTool, arguments: args })
          setTestResult(val)
        } catch (err) {
          setStatusMsg(String(err?.message ?? err))
        }
      }

      if (loadError) {
        return h('section', { className: 'dshk-page' }, [
          h('h2', { className: 'dshk-title', key: 't' }, T.title),
          h('p', { className: 'dshk-hint', key: 'e' }, T.loadFailed(loadError)),
          h('button', { type: 'button', className: 'dshk-btn', key: 'r', onClick: load }, T.retry),
        ])
      }
      if (!snapshot) {
        return h('section', { className: 'dshk-page' }, [
          h('h2', { className: 'dshk-title', key: 't' }, T.title),
          h('p', { className: 'dshk-hint', key: 'l' }, T.loading),
        ])
      }

      const cfg = snapshot.config
      const builtins = cfg.builtins ?? {}

      const saveCustomHook = () => {
        const list = cfg.hooks ?? []
        const nextHooks = editingId !== null
          ? list.map((item) => (item.id === editingId ? { ...item, ...draft, id: editingId } : item))
          : [...list, { ...draft, enabled: true }]
        void savePatch({ hooks: nextHooks }).then(() => {
          setShowForm(false)
          setEditingId(null)
          setDraft({ ...EMPTY_DRAFT })
        })
      }

      const openEditHook = (item) => {
        setEditingId(item.id)
        setDraft({
          name: item.name ?? '',
          event: item.event ?? 'PreToolUse',
          matcher: item.matcher ?? '',
          pathGlob: item.pathGlob ?? '',
          argPattern: item.argPattern ?? '',
          type: item.type ?? 'rule',
          action: item.action ?? 'deny',
          reason: item.reason ?? '',
          command: item.command ?? '',
          blockOnFail: item.blockOnFail === true,
          timeoutSec: item.timeoutSec ?? 30,
        })
        setShowForm(true)
      }

      const applyTemplate = (tpl, displayTitle) => {
        setEditingId(null)
        setDraft({
          name: displayTitle.replace(/^\+\s*/, ''),
          event: tpl.event,
          matcher: tpl.matcher,
          pathGlob: tpl.pathGlob,
          argPattern: tpl.argPattern,
          type: tpl.type,
          action: tpl.action,
          reason: tpl.reason,
          command: tpl.command,
          blockOnFail: tpl.blockOnFail,
          timeoutSec: tpl.timeoutSec,
        })
        setShowForm(true)
      }

      const toggleHook = (idx) => {
        const nextHooks = cfg.hooks.map((item, i) => (i === idx ? { ...item, enabled: !item.enabled } : item))
        void savePatch({ hooks: nextHooks })
      }

      const removeHook = (idx) => {
        const nextHooks = cfg.hooks.filter((_, i) => i !== idx)
        void savePatch({ hooks: nextHooks })
      }

      return h('section', { className: 'dshk-page', 'aria-label': T.navLabel }, [
        h('header', { className: 'dshk-head', key: 'head' }, [
          h('h2', { className: 'dshk-title', key: 't' }, T.title),
          h('p', { className: 'dshk-lead', key: 'l' }, T.lead),
        ]),

        h('div', { className: 'dshk-card', key: 'master' }, [
          h('div', { className: 'dshk-row', key: 'm1' }, [
            h('div', { className: 'dshk-col', key: 'txt' }, [
              h('span', { className: 'dshk-card-title', key: 't' }, T.masterTitle),
              h('span', { className: 'dshk-hint', key: 'h' }, T.masterHint),
            ]),
            h(Switch, { key: 'sw', checked: cfg.enabled, label: T.masterTitle, onChange: (v) => void savePatch({ enabled: v }) }),
          ]),
          h('div', { className: 'dshk-row', key: 'm2' }, [
            h('div', { className: 'dshk-col', key: 'txt' }, [
              h('span', { className: 'dshk-label', key: 't' }, T.projectHooksTitle),
              h('span', { className: 'dshk-hint', key: 'h' }, T.projectHooksHint),
            ]),
            h(Switch, { key: 'sw', checked: cfg.allowProjectHooks, label: T.projectHooksTitle, onChange: (v) => void savePatch({ allowProjectHooks: v }) }),
          ]),
          h('div', { className: 'dshk-row', key: 'm3' }, [
            h('div', { className: 'dshk-col', key: 'txt' }, [
              h('span', { className: 'dshk-label', key: 't' }, T.projectCmdsTitle),
              h('span', { className: 'dshk-hint', key: 'h' }, T.projectCmdsHint),
            ]),
            h(Switch, { key: 'sw', checked: cfg.allowProjectCommands, label: T.projectCmdsTitle, onChange: (v) => void savePatch({ allowProjectCommands: v }) }),
          ]),
          h('div', { className: 'dshk-row', key: 'm4' }, [
            h('span', { className: 'dshk-label', key: 't' }, T.maxStopBlocks),
            h('input', {
              key: 'inp',
              type: 'number',
              min: 1,
              max: 5,
              className: 'dshk-input dshk-num',
              value: cfg.maxStopBlocks ?? 2,
              onChange: (e) => void savePatch({ maxStopBlocks: Number(e.target.value) }),
            }),
          ]),
        ]),

        h('div', { className: 'dshk-card', key: 'builtins' }, [
          h('span', { className: 'dshk-card-title', key: 't' }, T.builtinsTitle),
          h('div', { className: 'dshk-row', key: 'b1' }, [
            h('div', { className: 'dshk-col', key: 'txt' }, [
              h('span', { className: 'dshk-label', key: 't' }, T.builtinDangerTitle),
              h('span', { className: 'dshk-hint', key: 'h' }, T.builtinDangerHint),
            ]),
            h(Switch, { key: 'sw', checked: builtins.dangerousCommands !== false, label: T.builtinDangerTitle, onChange: (v) => void savePatch({ builtins: { ...builtins, dangerousCommands: v } }) }),
          ]),
          h('div', { className: 'dshk-row', key: 'b2' }, [
            h('div', { className: 'dshk-col', key: 'txt' }, [
              h('span', { className: 'dshk-label', key: 't' }, T.builtinSecretTitle),
              h('span', { className: 'dshk-hint', key: 'h' }, T.builtinSecretHint),
            ]),
            h(Switch, { key: 'sw', checked: builtins.sensitiveFiles !== false, label: T.builtinSecretTitle, onChange: (v) => void savePatch({ builtins: { ...builtins, sensitiveFiles: v } }) }),
          ]),
          h('div', { className: 'dshk-row', key: 'b3' }, [
            h('div', { className: 'dshk-col', key: 'txt' }, [
              h('span', { className: 'dshk-label', key: 't' }, T.builtinJsTitle),
              h('span', { className: 'dshk-hint', key: 'h' }, T.builtinJsHint),
            ]),
            h(Switch, { key: 'sw', checked: builtins.jsSyntaxCheck === true, label: T.builtinJsTitle, onChange: (v) => void savePatch({ builtins: { ...builtins, jsSyntaxCheck: v } }) }),
          ]),
          h('div', { className: 'dshk-row', key: 'b4' }, [
            h('div', { className: 'dshk-col', key: 'txt' }, [
              h('span', { className: 'dshk-label', key: 't' }, T.builtinPyTitle),
              h('span', { className: 'dshk-hint', key: 'h' }, T.builtinPyHint),
            ]),
            h(Switch, { key: 'sw', checked: builtins.pySyntaxCheck === true, label: T.builtinPyTitle, onChange: (v) => void savePatch({ builtins: { ...builtins, pySyntaxCheck: v } }) }),
          ]),
          h('div', { className: 'dshk-row', key: 'b5' }, [
            h('div', { className: 'dshk-col', key: 'txt' }, [
              h('span', { className: 'dshk-label', key: 't' }, T.builtinJsonTitle),
              h('span', { className: 'dshk-hint', key: 'h' }, T.builtinJsonHint),
            ]),
            h(Switch, { key: 'sw', checked: builtins.jsonSyntaxCheck === true, label: T.builtinJsonTitle, onChange: (v) => void savePatch({ builtins: { ...builtins, jsonSyntaxCheck: v } }) }),
          ]),
        ]),

        h('div', { className: 'dshk-card', key: 'custom' }, [
          h('div', { className: 'dshk-row', key: 'head' }, [
            h('span', { className: 'dshk-card-title', key: 't' }, T.customTitle),
            h('button', {
              type: 'button',
              className: 'dshk-btn',
              key: 'add',
              onClick: () => {
                if (showForm) {
                  setShowForm(false)
                  setEditingId(null)
                } else {
                  setEditingId(null)
                  setDraft({ ...EMPTY_DRAFT })
                  setShowForm(true)
                }
              },
            }, showForm ? T.cancelAdd : T.addHook),
          ]),
          h('div', { className: 'dshk-tpl-row', key: 'tpls' }, [
            h('span', { className: 'dshk-hint', key: 'lbl' }, T.tplLabel),
            h('button', { type: 'button', className: 'dshk-btn', key: 't1', onClick: () => applyTemplate(CLIENT_TEMPLATES[0], T.tplPostTest) }, T.tplPostTest),
            h('button', { type: 'button', className: 'dshk-btn', key: 't2', onClick: () => applyTemplate(CLIENT_TEMPLATES[1], T.tplStopTsc) }, T.tplStopTsc),
            h('button', { type: 'button', className: 'dshk-btn', key: 't3', onClick: () => applyTemplate(CLIENT_TEMPLATES[2], T.tplProtectDir) }, T.tplProtectDir),
          ]),
          showForm ? h('div', { className: 'dshk-form', key: 'form' }, [
            h('div', { className: 'dshk-grid', key: 'g1' }, [
              h('label', { className: 'dshk-field', key: 'name' }, [
                h('span', { className: 'dshk-hint', key: 'l' }, T.fieldName),
                h('input', { key: 'i', className: 'dshk-input', value: draft.name, onChange: (e) => setDraft({ ...draft, name: e.target.value }) }),
              ]),
              h('label', { className: 'dshk-field', key: 'ev' }, [
                h('span', { className: 'dshk-hint', key: 'l' }, T.fieldEvent),
                h('span', { className: 'dshk-picker', key: 'pw' }, h('select', { key: 's', className: 'dshk-select', value: draft.event, onChange: (e) => setDraft({ ...draft, event: e.target.value }) }, [
                  h('option', { value: 'PreToolUse', key: 'pre' }, 'PreToolUse'),
                  h('option', { value: 'PostToolUse', key: 'post' }, 'PostToolUse'),
                  h('option', { value: 'Stop', key: 'stop' }, 'Stop'),
                ])),
              ]),
              h('label', { className: 'dshk-field', key: 'type' }, [
                h('span', { className: 'dshk-hint', key: 'l' }, T.fieldType),
                h('span', { className: 'dshk-picker', key: 'pw' }, h('select', { key: 's', className: 'dshk-select', value: draft.type, onChange: (e) => setDraft({ ...draft, type: e.target.value }) }, [
                  h('option', { value: 'rule', key: 'r' }, T.typeRule),
                  h('option', { value: 'command', key: 'c' }, T.typeCommand),
                ])),
              ]),
            ]),
            h('div', { className: 'dshk-grid', key: 'g2' }, [
              h('label', { className: 'dshk-field', key: 'm' }, [
                h('span', { className: 'dshk-hint', key: 'l' }, T.fieldMatcher),
                h('input', { key: 'i', className: 'dshk-input', value: draft.matcher, onChange: (e) => setDraft({ ...draft, matcher: e.target.value }) }),
              ]),
              h('label', { className: 'dshk-field', key: 'pg' }, [
                h('span', { className: 'dshk-hint', key: 'l' }, T.fieldPathGlob),
                h('input', { key: 'i', className: 'dshk-input', value: draft.pathGlob, onChange: (e) => setDraft({ ...draft, pathGlob: e.target.value }) }),
              ]),
              h('label', { className: 'dshk-field', key: 'ap' }, [
                h('span', { className: 'dshk-hint', key: 'l' }, T.fieldArgPattern),
                h('input', { key: 'i', className: 'dshk-input', value: draft.argPattern, onChange: (e) => setDraft({ ...draft, argPattern: e.target.value }) }),
              ]),
            ]),
            draft.type === 'rule'
              ? h('div', { className: 'dshk-grid', key: 'g3' }, [
                h('label', { className: 'dshk-field', key: 'act' }, [
                  h('span', { className: 'dshk-hint', key: 'l' }, T.fieldAction),
                  h('span', { className: 'dshk-picker', key: 'pw' }, h('select', { key: 's', className: 'dshk-select', value: draft.action, onChange: (e) => setDraft({ ...draft, action: e.target.value }) }, [
                    h('option', { value: 'deny', key: 'd' }, T.actionDeny),
                    h('option', { value: 'ask', key: 'a' }, T.actionAsk),
                  ])),
                ]),
                h('label', { className: 'dshk-field', key: 'rsn' }, [
                  h('span', { className: 'dshk-hint', key: 'l' }, T.fieldReason),
                  h('input', { key: 'i', className: 'dshk-input', value: draft.reason, onChange: (e) => setDraft({ ...draft, reason: e.target.value }) }),
                ]),
              ])
              : h('div', { className: 'dshk-col', key: 'g3c-wrap' }, [
                h('div', { className: 'dshk-grid', key: 'g3c' }, [
                  h('label', { className: 'dshk-field', key: 'cmd' }, [
                    h('span', { className: 'dshk-hint', key: 'l' }, T.fieldCommand),
                    h('input', { key: 'i', className: 'dshk-input', value: draft.command, onChange: (e) => setDraft({ ...draft, command: e.target.value }) }),
                  ]),
                  h('label', { className: 'dshk-field', key: 'to' }, [
                    h('span', { className: 'dshk-hint', key: 'l' }, T.fieldTimeout),
                    h('input', { key: 'i', type: 'number', min: 2, max: 180, className: 'dshk-input', value: draft.timeoutSec, onChange: (e) => setDraft({ ...draft, timeoutSec: Number(e.target.value) }) }),
                  ]),
                ]),
                h('div', { className: 'dshk-row', key: 'bof' }, [
                  h('span', { className: 'dshk-hint', key: 'l' }, T.fieldBlockOnFail),
                  h(Switch, { key: 'sw', checked: draft.blockOnFail === true, label: T.fieldBlockOnFail, onChange: (v) => setDraft({ ...draft, blockOnFail: v }) }),
                ]),
              ]),
            h('div', { className: 'dshk-row', key: 'save' }, [
              h('span', { key: 'sp' }),
              h('button', { type: 'button', className: 'dshk-btn dshk-btn-primary', key: 'btn', onClick: saveCustomHook }, T.saveHook),
            ]),
          ]) : null,
          (cfg.hooks ?? []).length === 0
            ? h('span', { className: 'dshk-hint', key: 'empty' }, T.emptyHooks)
            : (cfg.hooks ?? []).map((item, idx) => h('div', { className: 'dshk-hook-item', key: item.id }, [
              h('div', { className: 'dshk-col', key: 'info' }, [
                h('span', { className: 'dshk-label', key: 'n' }, `${item.name} · ${item.event} (${item.type})`),
                h('span', { className: 'dshk-hint', key: 'm' }, item.type === 'command' ? item.command : (item.reason || item.matcher || '*')),
              ]),
              h('div', { className: 'dshk-actions', key: 'act' }, [
                h(Switch, { key: 'sw', checked: item.enabled !== false, label: item.name, onChange: () => toggleHook(idx) }),
                h('button', { key: 'edit', type: 'button', className: 'dshk-btn', onClick: () => openEditHook(item) }, T.editHook),
                h('button', { key: 'del', type: 'button', className: 'dshk-btn', onClick: () => removeHook(idx) }, T.deleteHook),
              ]),
            ])),
        ]),

        h('div', { className: 'dshk-card', key: 'tester' }, [
          h('span', { className: 'dshk-card-title', key: 't' }, T.testerTitle),
          h('span', { className: 'dshk-hint', key: 'h' }, T.testerHint),
          h('div', { className: 'dshk-grid', key: 'g' }, [
            h('label', { className: 'dshk-field', key: 'ev' }, [
              h('span', { className: 'dshk-hint', key: 'l' }, T.testerEvent),
              h('span', { className: 'dshk-picker', key: 'pw' }, h('select', { key: 's', className: 'dshk-select', value: testEvent, onChange: (e) => setTestEvent(e.target.value) }, [
                h('option', { value: 'PreToolUse', key: 'pre' }, 'PreToolUse'),
                h('option', { value: 'PostToolUse', key: 'post' }, 'PostToolUse'),
                h('option', { value: 'Stop', key: 'stop' }, 'Stop'),
              ])),
            ]),
            h('label', { className: 'dshk-field', key: 'tool' }, [
              h('span', { className: 'dshk-hint', key: 'l' }, T.testerTool),
              h('input', { key: 'i', className: 'dshk-input', value: testTool, onChange: (e) => setTestTool(e.target.value) }),
            ]),
            h('label', { className: 'dshk-field', key: 'arg' }, [
              h('span', { className: 'dshk-hint', key: 'l' }, T.testerArg),
              h('input', { key: 'i', className: 'dshk-input', value: testArg, onChange: (e) => setTestArg(e.target.value) }),
            ]),
            h('button', { key: 'run', type: 'button', className: 'dshk-btn', onClick: runDryTest }, T.testerRun),
          ]),
          testResult ? h('div', { className: 'dshk-col', key: 'res' }, [
            h('span', { className: 'dshk-label', key: 'sum' }, T.testerResult(testResult.decision?.kind ?? (testResult.block ? 'block' : testResult.kind), (testResult.audits ?? []).length)),
            ...(testResult.audits ?? []).map((a, i) => h('span', { className: 'dshk-hint', key: `a-${i}` }, `• [${a.decision}] ${a.hookName}${a.output ? ` — ${a.output}` : ''}`)),
          ]) : null,
        ]),

        h('div', { className: 'dshk-card', key: 'audit' }, [
          h('div', { className: 'dshk-row', key: 'head' }, [
            h('span', { className: 'dshk-card-title', key: 't' }, T.auditTitle),
            h('button', { type: 'button', className: 'dshk-btn', key: 'clr', onClick: () => void postState({ op: 'clearAudit' }).then(setSnapshot) }, T.auditClear),
          ]),
          (snapshot.auditLog ?? []).length === 0
            ? h('span', { className: 'dshk-hint', key: 'empty' }, T.auditEmpty)
            : (snapshot.auditLog ?? []).slice(0, 15).map((entry, idx) => h('div', { className: 'dshk-audit-item', key: `${entry.at}-${idx}` }, [
              h('div', { className: 'dshk-audit-row', key: 'top' }, [
                h('span', { className: 'dshk-pill', key: 'ev' }, `${entry.event} · ${entry.decision}`),
                h('span', { className: 'dshk-label dshk-audit-name', key: 'name' }, `${entry.hookName}${entry.toolName ? ` (${entry.toolName})` : ''}`),
                h('span', { className: 'dshk-hint', key: 'ms' }, `${formatClock(entry.at)} · ${entry.durationMs ?? 0}ms`),
              ]),
              entry.output ? h('span', { className: 'dshk-hint dshk-audit-out', key: 'out', title: entry.output }, entry.output) : null,
            ])),
        ]),

        statusMsg ? h('span', { className: 'dshk-hint', key: 'status', role: 'status' }, statusMsg) : null,
      ])
    }

    const STYLES = `
.dshk-page{display:flex;flex-direction:column;gap:12px;max-width:880px;min-width:0;padding:4px 0 28px;color:var(--dsw-alias-label-primary);box-sizing:border-box}
.dshk-head{display:flex;flex-direction:column;gap:6px;margin-bottom:2px}
.dshk-title{margin:0;font-size:16px;font-weight:500;line-height:24px;color:var(--dsw-alias-label-primary)}
.dshk-lead{margin:0;font-size:14px;line-height:22px;color:var(--dsw-alias-label-secondary);max-width:76ch}
.dshk-card{display:flex;flex-direction:column;gap:12px;padding:14px 16px;border:1px solid var(--dsw-alias-border-l2);border-radius:12px;background:var(--dsw-alias-bg-layer-1)}
.dshk-card-title{font-size:13px;font-weight:600;line-height:19px}
.dshk-row{display:flex;align-items:center;justify-content:space-between;gap:14px}
.dshk-col{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1 1 auto}
.dshk-label{font-size:12px;font-weight:500;line-height:18px}
.dshk-hint{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.dshk-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;align-items:end}
.dshk-field{display:flex;flex-direction:column;gap:4px;min-width:0}
.dshk-input{width:100%;box-sizing:border-box;height:32px;padding:0 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-family:inherit;font-size:12px}
.dshk-picker{position:relative;display:block;min-width:0}
.dshk-picker::after{content:'';position:absolute;right:11px;top:50%;width:6px;height:6px;margin-top:-4px;border-right:1.4px solid var(--dsw-alias-label-secondary);border-bottom:1.4px solid var(--dsw-alias-label-secondary);transform:rotate(45deg);pointer-events:none;opacity:.8}
.dshk-select{appearance:none;-webkit-appearance:none;width:100%;box-sizing:border-box;height:32px;padding:0 26px 0 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-family:inherit;font-size:12px;line-height:30px;cursor:pointer}
.dshk-num{width:80px}
.dshk-btn{appearance:none;border:1px solid var(--dsw-alias-border-l2);border-radius:7px;background:transparent;color:var(--dsw-alias-label-primary);font-family:inherit;font-size:12px;line-height:20px;padding:3px 10px;cursor:pointer}
.dshk-btn:hover{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary)}
.dshk-btn-primary{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary);font-weight:500}
.dshk-tpl-row{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.dshk-switch{position:relative;flex:none;width:34px;height:20px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);cursor:pointer;padding:0}
.dshk-switch::after{content:'';position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:var(--dsw-alias-label-secondary);transition:transform .18s ease}
.dshk-switch[data-on="true"]{background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary)}
.dshk-switch[data-on="true"]::after{transform:translateX(14px);background:var(--dsw-alias-bg-base)}
.dshk-form{display:flex;flex-direction:column;gap:10px;padding:10px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-base)}
.dshk-hook-item{display:flex;align-items:center;justify-content:space-between;gap:10px;padding-top:8px;border-top:1px solid var(--dsw-alias-border-l2)}
.dshk-audit-item{display:flex;flex-direction:column;gap:3px;padding-top:8px;border-top:1px solid var(--dsw-alias-border-l2)}
.dshk-audit-row{display:flex;align-items:center;justify-content:space-between;gap:10px}
.dshk-audit-name{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dshk-audit-out{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%}
.dshk-actions{display:flex;align-items:center;gap:8px;flex:none}
.dshk-pill{display:inline-flex;align-items:center;padding:1px 7px;border-radius:999px;font-size:11px;border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary);flex:none}
`

    function wrapBoundary(Component) {
      if (typeof React.Component !== 'function') return Component
      return class HooksBoundary extends React.Component {
        constructor(props) {
          super(props)
          this.state = { failed: false }
        }
        static getDerivedStateFromError() {
          return { failed: true }
        }
        render() {
          if (this.state.failed) return null
          return h(Component, this.props)
        }
      }
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.effect(() => {
          const tag = document.createElement('style')
          tag.dataset.plugin = 'dsh-hooks'
          tag.textContent = STYLES
          document.head.appendChild(tag)
          return () => { tag.remove() }
        }, 'dsh-hooks: styles')

        ctx.effect(() => {
          const root = document.documentElement
          const sync = () => { adoptLanguage(detectLanguage()) }
          let observer
          if (typeof MutationObserver === 'function') {
            observer = new MutationObserver(sync)
            observer.observe(root, { attributes: true, attributeFilter: ['lang'] })
          }
          return () => { if (observer !== undefined) observer.disconnect() }
        }, 'dsh-hooks: locale follow')

        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'hooks',
          order: 31,
          label: () => text.navLabel,
        }, wrapBoundary(HooksPage)))
      },
    }
  },
})
