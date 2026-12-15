/**
 * dsh-hooks — Pure lifecycle hook evaluation engine.
 * Zero DSH runtime imports so it can be unit-tested standalone.
 */

import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'

export const HOOK_EVENTS = ['PreToolUse', 'PostToolUse', 'Stop']
export const HOOK_TYPES = ['rule', 'command']

const SHELL_TOOL_NAMES = new Set(['pwsh', 'powershell', 'bash', 'shell', 'run_command', 'terminal'])
const FILE_WRITE_TOOL_NAMES = new Set([
  'write', 'write_file', 'edit', 'edit_file', 'str_replace_editor',
  'apply_patch', 'fs_write', 'create_file', 'delete_file', 'patch',
  'multi_edit', 'replace_file_content', 'multi_replace_file_content',
])

function clampInt(value, min, max, fallback) {
  const num = Number(value)
  if (!Number.isFinite(num)) return fallback
  const int = Math.round(num)
  if (int < min) return min
  if (int > max) return max
  return int
}

export function normalizeHook(raw) {
  if (raw === null || typeof raw !== 'object') return null
  const event = HOOK_EVENTS.includes(raw.event) ? raw.event : 'PreToolUse'
  const type = HOOK_TYPES.includes(raw.type) ? raw.type : 'rule'
  const id = typeof raw.id === 'string' && raw.id.trim() !== '' ? raw.id.trim() : randomUUID()
  const name = typeof raw.name === 'string' && raw.name.trim() !== '' ? raw.name.trim() : `Hook ${id.slice(0, 6)}`
  const matcher = typeof raw.matcher === 'string' ? raw.matcher.trim() : ''
  const pathGlob = typeof raw.pathGlob === 'string' ? raw.pathGlob.trim() : ''
  const argPattern = typeof raw.argPattern === 'string' ? raw.argPattern.trim() : ''
  const action = raw.action === 'ask' ? 'ask' : 'deny'
  const reason = typeof raw.reason === 'string' ? raw.reason.trim() : ''
  const command = typeof raw.command === 'string' ? raw.command.trim() : ''
  if (type === 'command' && command === '') return null
  return {
    id,
    name,
    enabled: raw.enabled !== false,
    event,
    matcher,
    ...(pathGlob !== '' ? { pathGlob } : {}),
    ...(argPattern !== '' ? { argPattern } : {}),
    type,
    ...(type === 'rule' ? { action, reason } : { command }),
    blockOnFail: raw.blockOnFail === true,
    injectOutput: raw.injectOutput !== false,
    failClosed: raw.failClosed === true,
    onError: raw.onError === true,
    includeSubagents: raw.includeSubagents === true,
    timeoutSec: clampInt(raw.timeoutSec, 2, 180, 30),
    ...(raw.source === 'project' ? { source: 'project' } : {}),
  }
}

export function normalizeConfig(raw) {
  const src = raw !== null && typeof raw === 'object' ? raw : {}
  const builtinsSrc = src.builtins !== null && typeof src.builtins === 'object' ? src.builtins : {}
  const hooks = Array.isArray(src.hooks) ? src.hooks.map(normalizeHook).filter(Boolean) : []
  return {
    enabled: src.enabled !== false,
    allowProjectHooks: src.allowProjectHooks !== false,
    allowProjectCommands: src.allowProjectCommands !== false,
    maxStopBlocks: clampInt(src.maxStopBlocks, 1, 5, 2),
    builtins: {
      dangerousCommands: builtinsSrc.dangerousCommands !== false,
      sensitiveFiles: builtinsSrc.sensitiveFiles !== false,
      jsSyntaxCheck: builtinsSrc.jsSyntaxCheck === true,
      pySyntaxCheck: builtinsSrc.pySyntaxCheck === true,
      jsonSyntaxCheck: builtinsSrc.jsonSyntaxCheck === true,
    },
    hooks,
    updatedAt: Number.isFinite(src.updatedAt) ? Number(src.updatedAt) : 0,
  }
}

export function extractToolTarget(toolName, rawArgs) {
  let args = rawArgs
  if (typeof args === 'string') {
    try {
      args = JSON.parse(args)
    } catch {
      return { command: SHELL_TOOL_NAMES.has(toolName) ? rawArgs : '', filePath: '', argsText: rawArgs }
    }
  }
  if (args === null || typeof args !== 'object') {
    return { command: '', filePath: '', argsText: '' }
  }
  const cmd = args.command ?? args.cmd ?? args.CommandLine ?? ''
  const filePath = args.path ?? args.file_path ?? args.filePath ?? args.target_file ?? args.TargetFile ?? args.filename ?? ''
  let argsText = ''
  try {
    argsText = JSON.stringify(args)
  } catch {
    argsText = ''
  }
  return {
    command: typeof cmd === 'string' ? cmd : '',
    filePath: typeof filePath === 'string' ? filePath : '',
    argsText,
  }
}

function globToRegExp(glob) {
  const normalized = glob.replace(/\\/g, '/')
  let re = '^'
  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i]
    if (ch === '*') {
      if (normalized[i + 1] === '*') {
        if (normalized[i + 2] === '/') {
          re += '(?:.*/)?'
          i += 2
        } else {
          re += '.*'
          i += 1
        }
      } else {
        re += '[^/]*'
      }
    } else if (ch === '?') {
      re += '[^/]'
    } else if ('\\^$.|+()[]{}'.includes(ch)) {
      re += `\\${ch}`
    } else {
      re += ch
    }
  }
  re += '$'
  return new RegExp(re, 'i')
}

function matchPattern(pattern, value, isGlob = false) {
  if (!pattern || pattern === '*') return true
  if (typeof value !== 'string') return false
  if (isGlob) {
    // Support comma-separated globs like "*.js,*.mjs"
    const parts = pattern.split(',').map(p => p.trim()).filter(Boolean)
    const normalized = value.replace(/\\/g, '/')
    return parts.some(p => globToRegExp(p).test(normalized) || (!p.includes('/') && globToRegExp(`**/${p}`).test(normalized)))
  }
  // If wrapped in /.../, treat as regex; else support wildcard * or exact/substring regex
  try {
    const slashMatch = pattern.match(/^\/(.+)\/([gimsuy]*)$/)
    if (slashMatch) {
      return new RegExp(slashMatch[1], slashMatch[2] || 'i').test(value)
    }
    if (pattern.includes('*') && !pattern.includes('.*')) {
      const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')
      return new RegExp(`^${escaped}$`, 'i').test(value)
    }
    return new RegExp(pattern, 'i').test(value)
  } catch {
    return value.toLowerCase() === pattern.toLowerCase()
  }
}

export function matchesHook(hook, ctx) {
  if (hook === null || typeof hook !== 'object' || hook.enabled === false) return false
  if (hook.event !== ctx.event) return false
  if (ctx.isSubagent === true && hook.includeSubagents !== true) return false
  if (ctx.event !== 'Stop' && hook.matcher && !matchPattern(hook.matcher, ctx.toolName ?? '', false)) {
    return false
  }
  if (hook.pathGlob) {
    if (!ctx.filePath) return false
    if (!matchPattern(hook.pathGlob, ctx.filePath, true)) return false
  }
  if (hook.argPattern) {
    const haystack = ctx.command || ctx.argsText || ''
    if (!matchPattern(hook.argPattern, haystack, false)) return false
  }
  return true
}

export const HOOK_TEMPLATES = Object.freeze([
  Object.freeze({
    id: 'post-npm-test',
    name: '改后自动跑 npm test',
    event: 'PostToolUse',
    matcher: Array.from(FILE_WRITE_TOOL_NAMES).join('|'),
    pathGlob: '**/*.js,**/*.mjs,**/*.ts,**/*.tsx',
    argPattern: '',
    type: 'command',
    command: 'npm test',
    blockOnFail: true,
    timeoutSec: 60,
  }),
  Object.freeze({
    id: 'stop-tsc',
    name: '收尾前 TypeScript 类型检查',
    event: 'Stop',
    matcher: '',
    pathGlob: '',
    argPattern: '',
    type: 'command',
    command: 'npx tsc --noEmit',
    blockOnFail: true,
    timeoutSec: 60,
  }),
  Object.freeze({
    id: 'pre-protect-dir',
    name: '修改 config 目录前人工确认',
    event: 'PreToolUse',
    matcher: Array.from(FILE_WRITE_TOOL_NAMES).join('|'),
    pathGlob: '**/config/**,**/.dsh/**',
    argPattern: '',
    type: 'rule',
    action: 'ask',
    reason: '正在修改受保护的配置目录，请人工确认。',
    timeoutSec: 30,
  }),
])

const JS_SYNTAX_CHECK_CMD = 'node -e "const fs=require(\'node:fs\'),cp=require(\'node:child_process\'),f=process.env.DSH_FILE_PATH;if(!f||!fs.existsSync(f))process.exit(0);const src=fs.readFileSync(f,\'utf8\');const r=cp.spawnSync(process.execPath,[\'--check\',f],{encoding:\'utf8\'});if(r.status===0){if(/\\.js$/i.test(f)&&/^\\s*(?:import|export)\\b/m.test(src)){const m=cp.spawnSync(process.execPath,[\'--input-type=module\',\'--check\'],{input:src,encoding:\'utf8\'});if(m.status!==0){process.stderr.write(m.stderr||\'\');process.exit(m.status||1);}}process.exit(0);}const e=r.stderr||\'\';if(/\\.js$/i.test(f)&&/outside a module|Unexpected token .*export|Failed to load the ES module|import\\.meta/i.test(e)){const m=cp.spawnSync(process.execPath,[\'--input-type=module\',\'--check\'],{input:src,encoding:\'utf8\'});if(m.status===0)process.exit(0);process.stderr.write(m.stderr||e);process.exit(m.status||1);}process.stderr.write(e);process.exit(r.status||1);"'

export function expandBuiltinHooks(builtins) {
  const b = builtins ?? {}
  const list = []
  if (b.dangerousCommands !== false) {
    list.push({
      id: 'builtin:dangerous-commands',
      name: '高危命令防线（rm -rf / Remove-Item / force push / reset --hard / git clean）',
      enabled: true,
      event: 'PreToolUse',
      matcher: 'pwsh|powershell|bash|shell|run_command|terminal',
      argPattern: '/(?:rm\\s+-[a-z]*r[a-z]*f\\s+(?:\\/|~|\\*|[a-z]:\\\\)|remove-item\\s+.*(?:-recurse|-r)\\s+.*(?:-force|-f)|remove-item\\s+.*(?:-force|-f)\\s+.*(?:-recurse|-r)|(?:rd|rmdir)\\s+\\/s\\s+\\/q\\s+(?:[a-z]:\\\\|\\*)|git\\s+push\\s+(?:.*\\s)?(?:--force|-f)(?:\\s|$)|git\\s+reset\\s+--hard\\b|git\\s+clean\\s+(?:-[a-z]*f[a-z]*d|-[a-z]*d[a-z]*f)|format\\s+[a-z]:|diskpart\\b|mkfs\\b|:\\(\\)\\{\\s*:\\|:\\s*&\\s*\\};:)/i',
      type: 'rule',
      action: 'deny',
      reason: 'dsh-hooks 内置安全策略拦截了高危破坏性命令；如确需执行请在 Hook 设置中关闭或改用安全命令。',
      includeSubagents: true,
    })
  }
  if (b.sensitiveFiles !== false) {
    list.push({
      id: 'builtin:sensitive-files',
      name: '敏感凭据文件保护（.env / .credentials.yaml / 私钥）',
      enabled: true,
      event: 'PreToolUse',
      matcher: Array.from(FILE_WRITE_TOOL_NAMES).join('|'),
      pathGlob: '**/.env,**/.env.*,**/.credentials.yaml,**/.credentials.yml,**/id_rsa,**/id_ed25519,**/*.pem,**/*.key',
      type: 'rule',
      action: 'ask',
      reason: 'dsh-hooks 检测到正在修改敏感凭据或私钥文件，需要人工确认。',
      includeSubagents: true,
    })
  }
  if (b.jsSyntaxCheck === true) {
    list.push({
      id: 'builtin:js-syntax-check',
      name: 'JS/MJS/CJS 改动即时语法校验（CJS/ESM 自适应）',
      enabled: true,
      event: 'PostToolUse',
      matcher: Array.from(FILE_WRITE_TOOL_NAMES).join('|'),
      pathGlob: '**/*.js,**/*.mjs,**/*.cjs',
      type: 'command',
      command: JS_SYNTAX_CHECK_CMD,
      blockOnFail: true,
      injectOutput: true,
      timeoutSec: 15,
      includeSubagents: false,
    })
  }
  if (b.pySyntaxCheck === true) {
    list.push({
      id: 'builtin:py-syntax-check',
      name: 'Python 改动即时语法校验（py_compile）',
      enabled: true,
      event: 'PostToolUse',
      matcher: Array.from(FILE_WRITE_TOOL_NAMES).join('|'),
      pathGlob: '**/*.py',
      type: 'command',
      command: 'python -m py_compile "{{file}}"',
      blockOnFail: true,
      injectOutput: true,
      timeoutSec: 15,
      includeSubagents: false,
    })
  }
  if (b.jsonSyntaxCheck === true) {
    list.push({
      id: 'builtin:json-syntax-check',
      name: 'JSON 改动即时格式校验（JSON.parse）',
      enabled: true,
      event: 'PostToolUse',
      matcher: Array.from(FILE_WRITE_TOOL_NAMES).join('|'),
      pathGlob: '**/*.json',
      type: 'command',
      command: 'node -e "JSON.parse(require(\'node:fs\').readFileSync(process.env.DSH_FILE_PATH,\'utf8\'))"',
      blockOnFail: true,
      injectOutput: true,
      timeoutSec: 10,
      includeSubagents: false,
    })
  }
  return list
}

export function mergeProjectHooks(globalConfig, projectJson) {
  const cfg = normalizeConfig(globalConfig)
  const effective = [...expandBuiltinHooks(cfg.builtins), ...cfg.hooks]
  if (!cfg.allowProjectHooks || !projectJson || !Array.isArray(projectJson.hooks)) {
    return effective
  }
  for (const raw of projectJson.hooks) {
    const h = normalizeHook({ ...raw, source: 'project' })
    if (!h) continue
    if (h.type === 'command' && !cfg.allowProjectCommands) continue
    effective.push(h)
  }
  return effective
}

function interpolateCommand(template, payload) {
  const file = String(payload.filePath ?? '').replace(/"/g, '\\"')
  const tool = String(payload.toolName ?? '').replace(/"/g, '\\"')
  const cwd = String(payload.cwd ?? '').replace(/"/g, '\\"')
  return template
    .replace(/\{\{file\}\}/g, file)
    .replace(/\{\{tool\}\}/g, tool)
    .replace(/\{\{cwd\}\}/g, cwd)
}

function killTree(child) {
  if (!child?.pid) return
  try {
    if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
    } else {
      child.kill('SIGKILL')
    }
  } catch {
    // Ignore
  }
}

export function runCommandHook(hook, payload, options = {}) {
  const cmd = interpolateCommand(hook.command, payload)
  const cwd = payload.cwd || process.cwd()
  const timeoutMs = (hook.timeoutSec ?? 30) * 1000
  const signal = options.signal

  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve({ code: -1, stdout: '', stderr: 'aborted', timedOut: false, aborted: true })
      return
    }
    let settled = false
    let timedOut = false
    const outChunks = []
    const errChunks = []
    let outBytes = 0
    let errBytes = 0
    const MAX_BYTES = 16 * 1024

    const child = spawn(cmd, {
      cwd,
      shell: true,
      windowsHide: true,
      env: {
        ...process.env,
        DSH_HOOK_EVENT: String(payload.event ?? ''),
        DSH_HOOK_ID: String(hook.id ?? ''),
        DSH_TOOL_NAME: String(payload.toolName ?? ''),
        DSH_CWD: String(cwd),
        DSH_FILE_PATH: String(payload.filePath ?? ''),
        DSH_SESSION_ID: String(payload.sessionId ?? ''),
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    })

    const append = (chunks, getLen, setLen) => (buf) => {
      const cur = getLen()
      if (cur >= MAX_BYTES) return
      const slice = buf.length + cur > MAX_BYTES ? buf.subarray(0, MAX_BYTES - cur) : buf
      chunks.push(slice)
      setLen(cur + slice.length)
    }
    child.stdout?.on('data', append(outChunks, () => outBytes, (v) => { outBytes = v }))
    child.stderr?.on('data', append(errChunks, () => errBytes, (v) => { errBytes = v }))

    try {
      child.stdin?.on('error', () => {})
      child.stdin?.write(`${JSON.stringify({
        ...payload,
        hookId: hook.id,
        hookName: hook.name,
        cwd,
      })}\n`)
      child.stdin?.end()
    } catch {
      // Ignore stdin write error if child exited immediately
    }

    const finish = (code) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener?.('abort', onAbort)
      const stdout = Buffer.concat(outChunks).toString('utf8').trim()
      const stderr = Buffer.concat(errChunks).toString('utf8').trim()
      let json = null
      if (stdout.startsWith('{') && stdout.endsWith('}')) {
        try {
          json = JSON.parse(stdout)
        } catch {
          json = null
        }
      }
      resolve({
        code: typeof code === 'number' ? code : -1,
        stdout: stdout.length > 3500 ? `${stdout.slice(0, 3500)}\n…(已截断)` : stdout,
        stderr: stderr.length > 2000 ? `${stderr.slice(0, 2000)}\n…(已截断)` : stderr,
        json,
        timedOut,
        aborted: Boolean(signal?.aborted),
      })
    }

    const onAbort = () => {
      killTree(child)
      finish(-1)
    }
    signal?.addEventListener?.('abort', onAbort, { once: true })

    const timer = setTimeout(() => {
      timedOut = true
      killTree(child)
      finish(-1)
    }, timeoutMs)

    child.on('error', (err) => {
      errChunks.push(Buffer.from(String(err?.message ?? err)))
      finish(-1)
    })
    child.on('close', (code) => finish(code))
  })
}

export async function evaluatePreTool(hooks, payload, runner = runCommandHook, options = {}) {
  const matched = hooks.filter(h => matchesHook(h, payload))
  const audits = []
  let askReason = null

  for (const hook of matched) {
    const started = Date.now()
    if (hook.type === 'rule') {
      const decision = hook.action === 'ask' ? 'ask' : 'deny'
      const reason = hook.reason || `dsh-hooks 规则 [${hook.name}] ${decision === 'deny' ? '拦截' : '需要确认'}该操作`
      audits.push({
        at: started, event: 'PreToolUse', hookId: hook.id, hookName: hook.name,
        toolName: payload.toolName, decision, durationMs: Date.now() - started, output: reason,
      })
      if (decision === 'deny') {
        return { decision: { kind: 'deny', reason }, audits }
      }
      askReason = askReason ?? reason
      continue
    }

    if (options.dryRunCommands === false) {
      audits.push({
        at: started, event: 'PreToolUse', hookId: hook.id, hookName: hook.name,
        toolName: payload.toolName, decision: 'matched-skipped', durationMs: 0, output: hook.command,
      })
      continue
    }

    const res = await runner(hook, payload, options)
    const jsonDecision = res.json?.decision
    if (res.code === 2 || jsonDecision === 'deny' || jsonDecision === 'block') {
      const reason = String(res.json?.reason || res.stderr || res.stdout || `Hook [${hook.name}] 拒绝执行`)
      audits.push({
        at: started, event: 'PreToolUse', hookId: hook.id, hookName: hook.name,
        toolName: payload.toolName, decision: 'deny', durationMs: Date.now() - started, output: reason,
      })
      return { decision: { kind: 'deny', reason }, audits }
    }
    if (jsonDecision === 'ask') {
      const reason = String(res.json?.reason || `Hook [${hook.name}] 请求人工确认`)
      audits.push({
        at: started, event: 'PreToolUse', hookId: hook.id, hookName: hook.name,
        toolName: payload.toolName, decision: 'ask', durationMs: Date.now() - started, output: reason,
      })
      askReason = askReason ?? reason
      continue
    }
    if (res.code !== 0 && hook.failClosed === true) {
      const reason = String(res.stderr || res.stdout || `Hook [${hook.name}] 执行失败（failClosed, exit=${res.code}）`)
      audits.push({
        at: started, event: 'PreToolUse', hookId: hook.id, hookName: hook.name,
        toolName: payload.toolName, decision: 'deny', durationMs: Date.now() - started, output: reason,
      })
      return { decision: { kind: 'deny', reason }, audits }
    }
    audits.push({
      at: started, event: 'PreToolUse', hookId: hook.id, hookName: hook.name,
      toolName: payload.toolName, decision: 'allow', durationMs: Date.now() - started, output: res.stdout || res.stderr || '',
    })
  }

  if (askReason !== null) {
    return { decision: { kind: 'ask', reason: askReason }, audits }
  }
  return { decision: { kind: 'allow' }, audits }
}

export async function evaluatePostTool(hooks, payload, runner = runCommandHook, options = {}) {
  const matched = hooks.filter(h => matchesHook(h, payload) && (!payload.isError || h.onError === true))
  const audits = []
  const feedbacks = []

  for (const hook of matched) {
    const started = Date.now()
    if (hook.type === 'rule') {
      const msg = hook.reason || `Hook [${hook.name}] 提示`
      audits.push({
        at: started, event: 'PostToolUse', hookId: hook.id, hookName: hook.name,
        toolName: payload.toolName, decision: 'notice', durationMs: Date.now() - started, output: msg,
      })
      feedbacks.push({ hookName: hook.name, text: msg })
      continue
    }

    if (options.dryRunCommands === false) {
      audits.push({
        at: started, event: 'PostToolUse', hookId: hook.id, hookName: hook.name,
        toolName: payload.toolName, decision: 'matched-skipped', durationMs: 0, output: hook.command,
      })
      continue
    }

    const res = await runner(hook, payload, options)
    const shouldBlock = res.code === 2 || res.json?.decision === 'block' || (res.code !== 0 && hook.blockOnFail === true)
    const combined = [res.stdout, res.stderr].filter(Boolean).join('\n').trim()

    if (shouldBlock) {
      const reason = String(res.json?.reason || res.json?.feedback || combined || `PostToolUse Hook [${hook.name}] 检查未通过 (exit=${res.code})`)
      audits.push({
        at: started, event: 'PostToolUse', hookId: hook.id, hookName: hook.name,
        toolName: payload.toolName, decision: 'block', durationMs: Date.now() - started, output: reason,
      })
      return { kind: 'block', text: reason, audits }
    }

    audits.push({
      at: started, event: 'PostToolUse', hookId: hook.id, hookName: hook.name,
      toolName: payload.toolName, decision: 'accept', durationMs: Date.now() - started, output: combined,
    })
    if (hook.injectOutput !== false && combined !== '') {
      feedbacks.push({ hookName: hook.name, text: combined })
    }
  }

  return { kind: 'accept', feedbacks, audits }
}

export async function evaluateStop(hooks, payload, runner = runCommandHook, options = {}) {
  const matched = hooks.filter(h => matchesHook(h, payload))
  const audits = []

  for (const hook of matched) {
    const started = Date.now()
    if (hook.type === 'rule') {
      const reason = hook.reason || `Stop Hook [${hook.name}] 要求继续检查`
      audits.push({
        at: started, event: 'Stop', hookId: hook.id, hookName: hook.name,
        toolName: '', decision: 'block', durationMs: Date.now() - started, output: reason,
      })
      return { block: true, reason, hookName: hook.name, audits }
    }

    if (options.dryRunCommands === false) {
      audits.push({
        at: started, event: 'Stop', hookId: hook.id, hookName: hook.name,
        toolName: '', decision: 'matched-skipped', durationMs: 0, output: hook.command,
      })
      continue
    }

    const res = await runner(hook, payload, options)
    const shouldBlock = res.code === 2 || res.json?.decision === 'block' || (res.code !== 0 && hook.blockOnFail === true)
    const combined = [res.stdout, res.stderr].filter(Boolean).join('\n').trim()

    if (shouldBlock) {
      const reason = String(res.json?.reason || res.json?.feedback || combined || `Stop Hook [${hook.name}] 检查未通过 (exit=${res.code})`)
      audits.push({
        at: started, event: 'Stop', hookId: hook.id, hookName: hook.name,
        toolName: '', decision: 'block', durationMs: Date.now() - started, output: reason,
      })
      return { block: true, reason, hookName: hook.name, audits }
    }

    audits.push({
      at: started, event: 'Stop', hookId: hook.id, hookName: hook.name,
      toolName: '', decision: 'allow', durationMs: Date.now() - started, output: combined,
    })
  }

  return { block: false, audits }
}
