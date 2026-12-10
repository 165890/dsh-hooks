/**
 * dsh-hooks — Host half.
 *
 * Declarative lifecycle hooks engine for DeepSeek Harness:
 * - PreToolUse  -> ctx.on('tools/pre-execute', ...)
 * - PostToolUse -> ctx.on('tools/post-execute', ...)
 * - Stop        -> ctx.on('agent/turn-stopping', ...)
 * - Settings API -> POST /api/dsh-hooks/state
 */

import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import {
  evaluatePostTool,
  evaluatePreTool,
  evaluateStop,
  extractToolTarget,
  mergeProjectHooks,
  normalizeConfig,
  runCommandHook,
} from './engine.js'

const STATE_PATH = '/api/dsh-hooks/state'
const STATE_FILE = 'dsh-hooks.json'
const AUDIT_FILE = 'dsh-hooks.audit.json'
const MAX_AUDIT_ENTRIES = 50

function clone(value) {
  if (value === undefined) return undefined
  return JSON.parse(JSON.stringify(value))
}

function reply(value, status = 200) {
  return Response.json(value, { status, headers: { 'cache-control': 'no-store' } })
}

function homeDirectory() {
  const fromEnv = process.env.DSH_HOME
  return typeof fromEnv === 'string' && fromEnv !== '' ? fromEnv : join(homedir(), '.dsh')
}

function createNoticeMessage(summary, text) {
  return Object.freeze({
    id: randomUUID(),
    role: 'user',
    content: Object.freeze([Object.freeze({ type: 'text', text })]),
    source: Object.freeze({
      kind: 'dsh-hooks',
      form: 'notice',
      summary: summary.slice(0, 120),
    }),
  })
}

export function apply(ctx, initialSeed) {
  let config = normalizeConfig(initialSeed)
  let loaded = false
  let storageIssue
  const auditLog = []
  const projectCache = new Map()
  const stopRetriesBySession = new WeakMap()

  const statePath = () => join(homeDirectory(), STATE_FILE)
  const auditPath = () => join(homeDirectory(), AUDIT_FILE)
  let auditSaveTimer = null

  const flushAudit = async () => {
    auditSaveTimer = null
    try {
      await writeAtomic(auditPath(), `${JSON.stringify(auditLog.slice(0, MAX_AUDIT_ENTRIES))}\n`)
    } catch {
      // Never fail tool execution due to audit persistence
    }
  }

  const scheduleAuditSave = () => {
    if (auditSaveTimer !== null) return
    auditSaveTimer = setTimeout(() => { void flushAudit() }, 300)
  }

  const loadAudit = async () => {
    try {
      const raw = await readFile(auditPath(), 'utf8')
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) {
        auditLog.splice(0, auditLog.length, ...parsed.slice(0, MAX_AUDIT_ENTRIES))
      }
    } catch {
      // ENOENT or invalid JSON on audit file is non-fatal
    }
  }

  const recordAudits = (entries) => {
    if (!Array.isArray(entries) || entries.length === 0) return
    for (const entry of entries) {
      auditLog.unshift(entry)
    }
    if (auditLog.length > MAX_AUDIT_ENTRIES) {
      auditLog.length = MAX_AUDIT_ENTRIES
    }
    scheduleAuditSave()
  }

  const writeAtomic = async (target, content) => {
    await mkdir(dirname(target), { recursive: true })
    const tmp = `${target}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2, 8)}.tmp`
    try {
      await writeFile(tmp, content, 'utf8')
      await rename(tmp, target)
    } catch (error) {
      await unlink(tmp).catch(() => {})
      throw error
    }
  }

  const loadConfig = async () => {
    try {
      const text = await readFile(statePath(), 'utf8')
      config = normalizeConfig(JSON.parse(text))
      storageIssue = undefined
    } catch (error) {
      const code = typeof error?.code === 'string' ? error.code : ''
      if (code !== 'ENOENT') {
        storageIssue = { code: 'storage-read-failed', detail: String(error?.message ?? error) }
      }
    } finally {
      loaded = true
    }
  }

  const persistConfig = async () => {
    try {
      await writeAtomic(statePath(), `${JSON.stringify(clone(config), null, 2)}\n`)
      storageIssue = undefined
      return true
    } catch (error) {
      storageIssue = { code: 'storage-write-failed', detail: String(error?.message ?? error) }
      return false
    }
  }

  const resolveAgentCwd = (agent) => {
    const session = agent?.session
    if (session !== undefined) {
      try {
        const fromSvc = ctx.get('workingDirectory')?.get?.(session)
        if (typeof fromSvc === 'string' && fromSvc !== '') return fromSvc
      } catch {
        // Fallback to session header
      }
      if (typeof session.header?.cwd === 'string' && session.header.cwd !== '') {
        return session.header.cwd
      }
    }
    return process.cwd()
  }

  const loadProjectHooks = async (cwd) => {
    if (!config.allowProjectHooks || !cwd) return { json: null, status: { found: false } }
    const file = join(cwd, '.dsh', 'hooks.json')
    try {
      const st = await stat(file)
      const cached = projectCache.get(file)
      if (cached && cached.mtimeMs === st.mtimeMs) {
        return { json: cached.json, status: cached.status }
      }
      const raw = await readFile(file, 'utf8')
      const parsed = JSON.parse(raw)
      const count = Array.isArray(parsed?.hooks) ? parsed.hooks.length : 0
      const entry = { mtimeMs: st.mtimeMs, json: parsed, status: { found: true, file, count } }
      projectCache.set(file, entry)
      return { json: entry.json, status: entry.status }
    } catch (error) {
      if (error?.code === 'ENOENT') {
        projectCache.delete(file)
        return { json: null, status: { found: false, file } }
      }
      const status = { found: true, file, error: String(error?.message ?? error) }
      return { json: null, status }
    }
  }

  const getEffectiveHooks = async (cwd) => {
    const { json } = await loadProjectHooks(cwd)
    return mergeProjectHooks(config, json)
  }

  const snapshot = async () => {
    const cwd = process.cwd()
    const { status: projectStatus } = await loadProjectHooks(cwd)
    return {
      config: clone(config),
      loaded,
      storage: storageIssue === undefined,
      ...(storageIssue === undefined ? {} : { storageIssue: clone(storageIssue) }),
      auditLog: clone(auditLog),
      projectHooksStatus: projectStatus,
    }
  }

  ctx.effect(() => {
    void loadConfig()
    void loadAudit()
    return () => {
      if (auditSaveTimer !== null) {
        clearTimeout(auditSaveTimer)
        auditSaveTimer = null
      }
    }
  }, 'dsh-hooks: load config')

  // 1. PreToolUse -> tools/pre-execute
  ctx.effect(() => ctx.on('tools/pre-execute', async (exec, next) => {
    if (!config.enabled) return next()
    const cwd = resolveAgentCwd(exec?.agent)
    const hooks = await getEffectiveHooks(cwd)
    const target = extractToolTarget(exec?.name ?? '', exec?.arguments)
    const isSubagent = exec?.agent?.session?.header?.origin === 'subagent'
    const payload = {
      event: 'PreToolUse',
      toolName: exec?.name ?? '',
      command: target.command,
      filePath: target.filePath,
      argsText: target.argsText,
      arguments: exec?.arguments,
      cwd,
      sessionId: exec?.agent?.session?.id ?? '',
      isSubagent,
    }
    const { decision, audits } = await evaluatePreTool(hooks, payload, runCommandHook, { signal: exec?.signal })
    recordAudits(audits)
    if (decision.kind === 'deny') return { kind: 'deny', reason: decision.reason }
    if (decision.kind === 'ask') return { kind: 'ask', reason: decision.reason }
    return next()
  }), 'dsh-hooks: PreToolUse')

  // 2. PostToolUse -> tools/post-execute
  ctx.effect(() => ctx.on('tools/post-execute', async (exec, result, next) => {
    const decision = await next()
    if (!config.enabled) return decision
    if (decision?.kind === 'block') return decision
    const cwd = resolveAgentCwd(exec?.agent)
    const hooks = await getEffectiveHooks(cwd)
    const target = extractToolTarget(exec?.name ?? '', exec?.arguments)
    const isSubagent = exec?.agent?.session?.header?.origin === 'subagent'
    const payload = {
      event: 'PostToolUse',
      toolName: exec?.name ?? '',
      command: target.command,
      filePath: target.filePath,
      argsText: target.argsText,
      arguments: exec?.arguments,
      isError: result?.isError === true,
      cwd,
      sessionId: exec?.agent?.session?.id ?? '',
      isSubagent,
    }
    const out = await evaluatePostTool(hooks, payload, runCommandHook, { signal: exec?.signal })
    recordAudits(out.audits)
    if (out.kind === 'block') {
      return { kind: 'block', feedback: [{ type: 'text', text: out.text }] }
    }
    if (out.feedbacks.length > 0) {
      const existing = Array.isArray(decision?.additionalContexts) ? decision.additionalContexts : []
      const extra = out.feedbacks.map((fb) => createNoticeMessage(
        `Hook [${fb.hookName}] 检查反馈`,
        `[dsh-hooks · ${fb.hookName}]\n${fb.text}`,
      ))
      return {
        ...(decision ?? { kind: 'accept' }),
        additionalContexts: [...existing, ...extra],
      }
    }
    return decision
  }), 'dsh-hooks: PostToolUse')

  // 3. Stop -> agent/turn-stopping
  ctx.effect(() => ctx.on('agent/turn-stopping', async ({ agent, turn, signal }) => {
    if (!config.enabled || signal?.aborted) return
    const session = agent?.session
    if (session === undefined) return
    const isSubagent = session.header?.origin === 'subagent'
    const prev = stopRetriesBySession.get(session)
    const count = prev !== undefined && prev.turn === turn ? prev.count : 0
    if (count >= (config.maxStopBlocks ?? 2)) return

    const cwd = resolveAgentCwd(agent)
    const hooks = await getEffectiveHooks(cwd)
    const payload = {
      event: 'Stop',
      toolName: '',
      command: '',
      filePath: '',
      argsText: '',
      turn,
      cwd,
      sessionId: session.id ?? '',
      isSubagent,
    }
    const out = await evaluateStop(hooks, payload, runCommandHook, { signal })
    recordAudits(out.audits)
    if (out.block) {
      stopRetriesBySession.set(session, { turn, count: count + 1 })
      agent.steer(createNoticeMessage(
        `Stop Hook [${out.hookName}] 拦截收尾`,
        `[dsh-hooks · Stop Hook (${count + 1}/${config.maxStopBlocks})]\n规则「${out.hookName}」要求继续处理：\n${out.reason}`,
      ))
    }
  }), 'dsh-hooks: Stop')

  // 4. Authenticated Host HTTP route
  ctx.inject(['connection'], (scope) => {
    const connection = scope.get('connection')
    const register = typeof connection?.fetch?.register === 'function'
      ? connection.fetch.register.bind(connection.fetch)
      : undefined
    if (register === undefined) return

    scope.effect(() => register({
      path: STATE_PATH,
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      fetch: async (request) => {
        try {
          if (request.method === 'GET') return reply({ ok: true, value: await snapshot() })
          let body
          try {
            body = await request.json()
          } catch {
            body = undefined
          }
          const op = typeof body?.op === 'string' ? body.op : 'read'
          if (op === 'read') return reply({ ok: true, value: await snapshot() })
          if (op === 'clearAudit') {
            auditLog.length = 0
            await flushAudit()
            return reply({ ok: true, value: await snapshot() })
          }
          if (op === 'save') {
            const patch = body?.patch !== null && typeof body?.patch === 'object' ? body.patch : {}
            config = normalizeConfig({ ...config, ...patch, updatedAt: Date.now() })
            await persistConfig()
            return reply({ ok: true, value: await snapshot() })
          }
          if (op === 'test') {
            const event = typeof body?.event === 'string' ? body.event : 'PreToolUse'
            const toolName = typeof body?.toolName === 'string' ? body.toolName : 'bash'
            const args = body?.arguments ?? {}
            const cwd = typeof body?.cwd === 'string' && body.cwd.trim() !== '' ? body.cwd.trim() : process.cwd()
            const target = extractToolTarget(toolName, args)
            const hooks = await getEffectiveHooks(cwd)
            const payload = {
              event,
              toolName,
              command: target.command,
              filePath: target.filePath,
              argsText: target.argsText,
              arguments: args,
              cwd,
              isSubagent: false,
            }
            const dryOpts = { dryRunCommands: body?.executeCommands === true }
            let result
            if (event === 'PreToolUse') result = await evaluatePreTool(hooks, payload, runCommandHook, dryOpts)
            else if (event === 'PostToolUse') result = await evaluatePostTool(hooks, payload, runCommandHook, dryOpts)
            else result = await evaluateStop(hooks, payload, runCommandHook, dryOpts)
            return reply({
              ok: true,
              value: {
                ...result,
                matchedNames: (result?.audits ?? []).map(a => a.hookName),
              },
            })
          }
          return reply({ ok: false, error: { code: 'hooks/unknown-op', op } })
        } catch (error) {
          ctx.logger?.warn?.(`dsh-hooks: route failed: ${String(error?.message ?? error)}`)
          return reply({ ok: false, error: { code: 'hooks/internal', message: String(error?.message ?? error) } })
        }
      },
    }), 'dsh-hooks: state route')
  })
}
