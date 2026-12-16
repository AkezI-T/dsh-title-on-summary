/** 摘要完成后，依据全局主题和用户语言更新会话标题。 */
import { deriveTitle, matchesTitleLanguage, truncateTitle, userLanguageHint } from './title.js'
import { LLM_TITLE_DEFAULTS, generateTitleWithLlm } from './llm-title.js'

/** 插件名（与 package.json 的 name 一致）。 */
export const name = 'dsh-title-on-summary'
/** 没有必须在挂载前就位的服务：sessionTitle 与 llm 都用延迟注入拿，缺了也只是降级。 */
export const inject = []

const TITLE_MARKERS = {
  name,
  version: 1,
  tables: {
    revisions: {
      valueSchema: {
        parse(value) {
          if (!Number.isSafeInteger(value) || value < 0) throw new TypeError('invalid title event sequence')
          return value
        },
      },
    },
  },
}

/** 最多缓存多少个会话的最近用户消息；会话销毁时主动清理，这里只是兜底上限。 */
const MAX_ANCHOR_SESSIONS = 64
/** 每个会话最多记几条最近用户消息（llm-title.js 还会按字节再截一次）。 */
const MAX_RECENT_MESSAGES = 3
/** 单条消息最多保留多少字符。 */
const MAX_ANCHOR_CHARS = 500

/** 取一个有限数值；坏值一律回落默认，绝不把 NaN 传给模型调用。 */
function finiteOr(value, fallback) {
  return Number.isFinite(value) ? value : fallback
}

/** 取一个非空字符串；空串/null/数字都算没配。 */
function stringOrNull(value) {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}

/** 从 user/message 的 content 里取文本；只认 text 块，超长截断。 */
function userTextOf(content) {
  if (typeof content === 'string') return content.trim().slice(0, MAX_ANCHOR_CHARS)
  if (!Array.isArray(content)) return ''
  let text = ''
  for (const block of content) {
    if (block !== null && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string') {
      text += (text === '' ? '' : '\n') + block.text
      if (text.length >= MAX_ANCHOR_CHARS) break
    }
  }
  return text.trim().slice(0, MAX_ANCHOR_CHARS)
}

/**
 * 读配置。坏配置一律回落到默认值 —— 配置写错不该让插件挂载失败或悄悄改变行为。
 * @param config - cordis.patch.yml 里的 config。
 */
function readSettings(config) {
  const source = config !== null && typeof config === 'object' ? config : {}
  const rawLlm = source.llm !== null && typeof source.llm === 'object' ? source.llm : {}
  const llmNumber = (key) => finiteOr(rawLlm[key], LLM_TITLE_DEFAULTS[key])
  return {
    enabled: source.enabled !== false,
    debug: source.debug === true,
    maxLength: source.maxLength >= 1 && Number.isFinite(source.maxLength) ? Math.floor(source.maxLength) : 32,
    minLength: finiteOr(source.minLength, 4),
    titleSource: source.titleSource === 'local' ? 'local' : 'llm',
    llm: {
      provider: stringOrNull(rawLlm.provider),
      model: stringOrNull(rawLlm.model),
      maxInputBytes: llmNumber('maxInputBytes'),
      maxOutputTokens: llmNumber('maxOutputTokens'),
      timeoutMs: llmNumber('timeoutMs'),
      targetWords: llmNumber('targetWords'),
      targetCjkCharacters: llmNumber('targetCjkCharacters'),
    },
  }
}

/**
 * 挂载插件。
 * @param ctx - 宿主插件上下文。
 * @param config.enabled - 关掉就完全不订阅（默认 true）。
 * @param config.maxLength - 标题长度上限（默认 32 字符）。
 * @param config.minLength - 可接受的最短散文行（默认 4 字符）。
 * @param config.titleSource - 'llm'（默认，模型生成，失败落本地）或 'local'（只本地派生）。
 * @param config.llm - 模型生成参数：provider/model/maxInputBytes/maxOutputTokens/timeoutMs/targetWords/targetCjkCharacters。
 */
export function apply(ctx, config = {}) {
  const settings = readSettings(config)
  if (settings.enabled === false) return

  // 延迟注入：服务还没就位时不阻塞插件挂载，缺了也只是降级（不报错、不影响会话）。
  let titleService = null
  let llmService = null
  if (typeof ctx.inject === 'function') {
    ctx.inject(['sessionTitle'], (scoped) => {
      titleService = scoped.sessionTitle
    })
    ctx.inject(['llm'], (scoped) => {
      llmService = scoped.llm ?? null
    })
  } else {
    titleService = ctx.sessionTitle ?? null
    llmService = ctx.llm ?? null
  }

  if (typeof ctx.on !== 'function') return

  // 语言依据独立保留，最近消息轮换后仍能维持会话语言。
  const recentUserMessages = new Map()

  /** 记下一条真实用户消息；checkpoint / 工具通知一律跳过。 */
  const rememberUserMessage = (session, event) => {
    if (session === null || typeof session !== 'object' || typeof session.id !== 'string' || session.id === '') return
    const data = event.data !== null && typeof event.data === 'object' ? event.data : null
    if (data === null) return
    const source = data.source !== null && typeof data.source === 'object' ? data.source : null
    if (source === null || source.kind !== 'user') return
    const text = userTextOf(data.content)
    if (text === '') return
    const previous = recentUserMessages.get(session.id) ?? { messages: [], languageHint: '' }
    if (!recentUserMessages.has(session.id) && recentUserMessages.size >= MAX_ANCHOR_SESSIONS) {
      const oldest = recentUserMessages.keys().next()
      if (oldest.done !== true) recentUserMessages.delete(oldest.value)
    }
    recentUserMessages.set(session.id, {
      messages: previous.messages.concat(text).slice(-MAX_RECENT_MESSAGES),
      languageHint: userLanguageHint(text, previous.languageHint),
    })
  }

  const pending = new Map()
  const latest = new WeakMap()
  const debug = (message) => {
    if (settings.debug) ctx.logger?.info?.('[dsh-title-on-summary] ' + message)
  }

  // rename 和手动改名都写 user；只认本插件成功写入的那一版事件。
  const storage = ctx.get?.('storageDomain')
  const domain = storage?.open(TITLE_MARKERS).catch(() => {
    ctx.logger?.warn?.('[dsh-title-on-summary] title marker storage unavailable')
    return null
  })
  ctx.effect?.(() => async () => {
    for (const request of pending.values()) request.abort()
    pending.clear()
    await (await domain)?.close()
  })

  function cancel(id) {
    pending.get(id)?.abort()
    pending.delete(id)
  }

  ctx.on('session/event', (session, event) => {
    if (!session?.id || !event) return
    if (event.type === 'user/message') return rememberUserMessage(session, event)
    if (event.type === 'session/title') return cancel(session.id)
    if (event.type !== 'compaction/summary') return
    cancel(session.id)
    const request = new AbortController()
    pending.set(session.id, request)
    // 在 checkpoint 发布前截取真实消息；写入必须离开 append 的同步派发栈。
    const recent = recentUserMessages.get(session.id)
    queueMicrotask(async () => {
      try {
        await renameFromSummary(session, event.data?.summary, recent, request.signal)
      } catch {
        debug('status=skipped reason=unavailable')
      } finally {
        if (pending.get(session.id) === request) pending.delete(session.id)
      }
    })
  })

  ctx.on('session/disposed', (session) => {
    if (!session?.id) return
    cancel(session.id)
    recentUserMessages.delete(session.id)
    latest.delete(session)
  })

  async function renameFromSummary(session, summary, recent, signal) {
    const service = titleService
    if (signal.aborted || typeof service?.rename !== 'function' || typeof service.get !== 'function') return
    const markers = (await domain)?.table('revisions')
    if (signal.aborted) return
    const before = service.get(session)
    if (before?.source?.kind === 'user') {
      const owned = latest.get(session) ?? markers?.get(session.id)
      if (owned === undefined || owned !== before.eventSeq) {
        debug('status=skipped reason=protected')
        return
      }
    }

    const languageHint = recent?.languageHint ?? ''
    let title = null
    let source = 'local'
    if (settings.titleSource === 'llm' && llmService) {
      const generated = await generateTitleWithLlm(llmService, summary, {
        ...settings.llm,
        sessionId: session.id,
        currentTitle: before?.title,
        recentUserMessages: recent?.messages,
        languageHint,
        signal,
        debug,
      })
      if (signal.aborted) return
      const candidate = truncateTitle(generated, settings.maxLength)
      if (matchesTitleLanguage(candidate, languageHint)) {
        title = candidate
        source = 'llm'
      }
    }
    title ??= deriveTitle(summary, { ...settings, languageHint })
    if (!title) return debug('status=skipped reason=no-candidate')

    const current = service.get(session)
    if (signal.aborted || service !== titleService || current?.eventSeq !== before?.eventSeq || current?.title !== before?.title) {
      return debug('status=skipped reason=stale')
    }
    if (title === current?.title) return debug('status=skipped reason=unchanged')
    // rename 同步发布 session/title，发起写入前即结束本次请求。
    pending.delete(session.id)
    let written
    try {
      written = service.rename(session, title)
    } catch {
      ctx.logger?.warn?.('[dsh-title-on-summary] rename failed')
      return
    }
    debug('status=success source=' + source)
    if (!Number.isSafeInteger(written?.eventSeq)) return
    latest.set(session, written.eventSeq)
    // 只记录宿主实际接受的标题；提示失败不能影响自动标题的归属标记。
    if (written.title && written.title !== before?.title) {
      try {
        session.append('dsh-title-on-summary/updated', {
          previous: before?.title ?? '',
          title: written.title,
          source,
        })
      } catch {
        debug('status=skipped reason=card-unavailable')
      }
    }
    try {
      await markers?.put(session.id, written.eventSeq)
    } catch {
      ctx.logger?.warn?.('[dsh-title-on-summary] title marker not saved')
    }
  }
}
