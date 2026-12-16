/**
 * 从"总结"文本里派生一个会话标题候选。
 *
 * 纯函数，不依赖 DSH 运行时，**不调用任何模型**：总结本身已经是压缩过的正文，
 * 第一句像人话的散文通常就是这段会话在讲什么。
 *
 * 需要跳过的东西（否则会拿 "## 主要请求与意图" 这种小标题当标题）：
 * markdown 标题、表格行、代码围栏、引用、"xxx："这种纯标签行，以及 "<compacted-summary>" 这类整行的包装标签。
 * 首行带引文时优先取引文 —— 总结里第一条引文通常就是这段会话最原始的那句需求。
 *
 * @module title
 */

import { Buffer } from 'node:buffer'

/** 取出 ContentBlock[] 里的文本；summary 是块数组而不是字符串。 */
export function textBlocksToPlainText(blocks) {
  if (!Array.isArray(blocks)) return ''
  const parts = []
  for (const block of blocks) {
    if (block === null || typeof block !== 'object') continue
    if (block.type === 'text' && typeof block.text === 'string') parts.push(block.text)
  }
  return parts.join('\n')
}

/** 去掉行内 markdown 装饰与列表符号，压掉多余空白。 */
export function cleanLine(raw) {
  if (typeof raw !== 'string') return ''
  return raw
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '')
    .replace(/[*_`]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * 这一行能不能当标题：必须是散文，不能是结构性的 markdown。
 * @returns boolean
 */
export function isProseLine(line) {
  if (typeof line !== 'string' || line === '') return false
  if (/^[#>|]/.test(line)) return false
  // "<compacted-summary>" 这类整行的包装标签是外壳，不是内容
  if (/^<[^>]*>$/.test(line)) return false
  if (/^\|?[\s:|-]*\|[\s:|-]*$/.test(line)) return false
  if (/^(?:[-=]{3,})$/.test(line)) return false
  // 官方总结对空小节写 "(none)"，那不是标题
  if (/^\((?:none|n\/a)\)$/i.test(line)) return false
  if (/^（(?:无|暂无|没有)）$/.test(line)) return false
  // "主要请求与意图：" 这类纯标签行没有信息量
  if (/[：:]$/.test(line)) return false
  // 至少得有一个字母或汉字，否则多半是符号/代码片段
  return /[A-Za-z\u3400-\u9FFF]/.test(line)
}

/** 成对引号：中英文都要认（总结正文里两种都常见）。 */
const QUOTE_PAIRS = [
  ['"', '"'],
  ['“', '”'],
  ['「', '」'],
]

/**
 * 取第一个引文内容。
 * 总结的第一条引文通常就是这段会话最原始的那句需求，比 "Original (plugin #1): …" 这类前缀有用得多。
 * @param value - 候选行
 * @param minLength - 引文短于这个长度就不算数
 * @returns 引文；没有够长的引文时返回空串
 */
export function firstQuotedSpan(value, minLength = 4) {
  if (typeof value !== 'string') return ''
  let at = -1
  let text = ''
  for (const [open, close] of QUOTE_PAIRS) {
    const start = value.indexOf(open)
    if (start < 0 || (at >= 0 && start > at)) continue
    const end = value.indexOf(close, start + 1)
    if (end < 0) continue
    const inner = value.slice(start + 1, end).trim()
    if (inner.length < minLength) continue
    at = start
    text = inner
  }
  return text
}

/** 去掉 "Original (plugin #1): " 这类前缀标签，只留真正的内容。 */
export function stripLabelPrefix(value) {
  if (typeof value !== 'string') return ''
  const match = /^([^：:。！？!?]{1,30})[：:]\s*(.+)$/.exec(value)
  return match === null ? value : match[2].trim()
}

const BREAK_CHARS = [' ', '\t', '，', '。', '、', '；', '：', ',', '.', ';', '!', '?', '！', '？']

/**
 * 按字符数截断（CJK 按 1 个字符算，标题用不着按 token 精算）。
 * 尽量在标点或空格处断句 —— "…skill 和 M…" 这种切在词中间很难看。
 */
export function truncateTitle(value, maxLength) {
  if (typeof value !== 'string') return ''
  if (value.length <= maxLength) return value
  const head = value.slice(0, maxLength)
  let boundary = -1
  for (const char of BREAK_CHARS) {
    const at = head.lastIndexOf(char)
    if (at > boundary) boundary = at
  }
  // 断点太靠前（不到一半）就宁可硬截，免得标题只剩几个字
  // 两个分支都要把 '…' 算进 maxLength：head 已经是 slice(0, maxLength)，再拼省略号就超一个字符。
  if (boundary >= Math.floor(maxLength / 2)) return head.slice(0, boundary).trimEnd() + '…'
  const end = maxLength - 1
  return head.slice(0, /[\uD800-\uDBFF]/.test(head[end - 1]) ? end - 1 : end).trimEnd() + '…'
}

/** 全局目标与主要成果先于具体工作阶段。 */
const GLOBAL_SECTION_PATTERNS = [
  /^(?:primary request and intent|主要请求与意图|总体目标|会话目标)$/i,
  /^(?:progress|completed work|problem solving|主要成果|已完成|问题解决)$/i,
]

const CURRENT_SECTION_PATTERNS = [
  /^(?:current work|当前工作|当前进度|进行中)$/i,
  /^(?:next step|下一步)$/i,
  /^(?:pending jobs|待办(?:任务)?)$/i,
]

const SECTION_PATTERNS = [...GLOBAL_SECTION_PATTERNS, ...CURRENT_SECTION_PATTERNS]

/** 读一行 markdown 小标题；不是小标题返回 null。 */
function sectionHeading(raw) {
  if (typeof raw !== 'string') return null
  const match = /^#{1,6}\s+(.*\S)\s*$/.exec(raw)
  return match === null ? null : cleanLine(match[1])
}

/** 按 UTF-8 字节截断，保留完整码点。 */
export function truncateUtf8(text, maxBytes) {
  if (typeof text !== 'string' || !Number.isFinite(maxBytes) || maxBytes <= 0) return ''
  let used = 0
  let end = 0
  for (const character of text) {
    const point = character.codePointAt(0)
    const size = point <= 0x7f ? 1 : point <= 0x7ff ? 2 : point <= 0xffff ? 3 : 4
    if (used + size > maxBytes) break
    used += size
    end += character.length
  }
  return text.slice(0, end)
}

export function isAcknowledgement(text) {
  return /^(?:继续|好的?|可以|确认|确定|收到|明白|谢谢|ok(?:ay)?|yes|thanks|continue|go ahead)[。.!！\s]*$/i.test(text.trim())
}

/** 去掉技术片段后保留用户自然语言依据；短英文确认语不改变已有依据。 */
export function userLanguageHint(text, previous = '') {
  if (typeof text !== 'string') return previous
  if (previous && isAcknowledgement(text)) return previous
  const prose = text.replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`|(?:https?:\/\/|[A-Za-z]:[\\/])\S+/g, ' ')
    .replace(/\b[A-Z][A-Z0-9_-]*\b/g, ' ').trim()
  if (/[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(prose)) return prose
  if ((prose.match(/\p{L}{2,}/gu) ?? []).length >= 3) return prose
  return previous
}

/** 只校验可可靠区分的中文、日文、韩文和拉丁字母，其他语言交由模型遵循。 */
export function matchesTitleLanguage(title, hint) {
  if (typeof title !== 'string' || title.trim() === '') return false
  if (/[\u3040-\u30ff]/.test(hint)) return /[\u3040-\u30ff\u3400-\u9fff]/.test(title)
  if (/[\uac00-\ud7af]/.test(hint)) return /[\uac00-\ud7af]/.test(title)
  if (/[\u3400-\u9fff]/.test(hint) || !hint) return /[\u3400-\u9fff]/.test(title)
  if (/[A-Za-z]/.test(hint)) return /[A-Za-z]/.test(title) && !/[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(title)
  return true
}

function titleCandidate(raw, minLength) {
  const line = cleanLine(raw)
  if (line.length < minLength || !isProseLine(line)) return null
  const quoted = firstQuotedSpan(line, minLength)
  const candidate = quoted === '' ? stripLabelPrefix(line) : quoted
  return candidate.length >= minLength ? candidate : null
}

/** 分配预算只需确认小节有正文，不必选出最佳标题。 */
function hasSectionProse(lines, start, end) {
  let inFence = false
  for (let index = start; index < end; index += 1) {
    const raw = lines[index]
    if (/^\s*```/.test(raw)) { inFence = !inFence; continue }
    if (!inFence && titleCandidate(raw, 1) !== null) return true
  }
  return false
}

/** 全文能容纳时保留原文；超预算时为目标、成果、进展和背景分别保留空间。 */
export function prioritizeSummary(blocks, maxBytes) {
  if (maxBytes !== undefined && (!Number.isFinite(maxBytes) || maxBytes <= 0)) return ''
  const text = textBlocksToPlainText(blocks)
  if (maxBytes === undefined || Buffer.byteLength(text) <= maxBytes) return text
  const lines = text.split(/\r?\n/)
  const headings = []
  let inFence = false
  for (let index = 0; index < lines.length; index += 1) {
    if (/^\s*```/.test(lines[index])) { inFence = !inFence; continue }
    if (inFence) continue
    const heading = sectionHeading(lines[index])
    if (heading !== null) headings.push({ index, heading, level: lines[index].match(/^#+/)[0].length })
  }
  const recognized = headings.filter((item) => SECTION_PATTERNS.some((pattern) => pattern.test(item.heading)))
  const level = Math.min(...(recognized.length > 0 ? recognized : headings).map((item) => item.level))
  const roots = headings.filter((item) => item.level === level)
  if (roots.length === 0) return truncateUtf8(text, maxBytes)
  const groups = [[], [], [], []]
  if (roots[0].index > 0) groups[3].push(lines.slice(0, roots[0].index).join('\n'))
  for (let index = 0; index < roots.length; index += 1) {
    const current = roots[index]
    const end = roots[index + 1]?.index ?? lines.length
    if (!hasSectionProse(lines, current.index + 1, end)) continue
    const section = lines.slice(current.index, end).join('\n')
    const group = GLOBAL_SECTION_PATTERNS[0].test(current.heading) ? 0
      : GLOBAL_SECTION_PATTERNS[1].test(current.heading) ? 1
      : CURRENT_SECTION_PATTERNS.some((pattern) => pattern.test(current.heading)) ? 2 : 3
    groups[group].push(section)
  }
  const weights = [4, 3, 2, 1]
  const parts = groups.map((group, index) => {
    const text = group.join('\n')
    return { index, text, weight: weights[index], bytes: Buffer.byteLength(text) }
  }).filter((part) => part.bytes > 0)
  const output = []
  let remaining = Math.max(0, Math.floor(maxBytes) - Math.max(0, parts.length - 1))
  let weight = parts.reduce((sum, part) => sum + part.weight, 0)
  // 先满足每单位权重需求最小的类别，剩余预算按其余权重重新分配。
  parts.sort((a, b) => a.bytes / a.weight - b.bytes / b.weight)
  for (const part of parts) {
    const budget = Math.floor(remaining * part.weight / weight)
    const fits = part.bytes <= budget
    const value = fits ? part.text : truncateUtf8(part.text, budget)
    output[part.index] = value
    remaining -= fits ? part.bytes : Buffer.byteLength(value)
    weight -= part.weight
  }
  return output.filter(Boolean).join('\n')
}

/**
 * 派生标题。
 *
 * 选材顺序：总体目标、主要成果、当前工作、下一步、待办，最后回到全文第一句散文。
 *
 * @param blocks - 总结的 ContentBlock[]
 * @param options.maxLength - 标题上限（默认 32 字符）
 * @param options.minLength - 低于这个长度不算标题（默认 4）
 * @returns 标题字符串；找不到合适的散文行时返回 null（调用方应放弃改名，别写坏标题）
 */
export function deriveTitle(blocks, options = {}) {
  const maxLength = Number.isFinite(options.maxLength) && options.maxLength > 0 ? Math.floor(options.maxLength) : 32
  const minLength = Number.isFinite(options.minLength) && options.minLength >= 0 ? Math.floor(options.minLength) : 4
  const text = textBlocksToPlainText(blocks)
  if (text === '') return null
  let best = null
  let bestPriority = Infinity
  let priority = SECTION_PATTERNS.length
  const sections = []
  let inFence = false
  for (const raw of text.split(/\r?\n/)) {
    if (/^\s*```/.test(raw)) {
      inFence = !inFence
      continue
    }
    if (inFence) continue
    const heading = sectionHeading(raw)
    if (heading !== null) {
      const level = raw.match(/^#+/)[0].length
      while (sections.length > 0 && sections[sections.length - 1].level >= level) sections.pop()
      // 子节沿用最外层已识别的主题，同一优先级只取第一句。
      const parent = sections.at(-1)
      priority = parent?.priority ?? SECTION_PATTERNS.length
      if (priority === SECTION_PATTERNS.length) {
        const rank = SECTION_PATTERNS.findIndex((pattern) => pattern.test(heading))
        if (rank >= 0) priority = rank
      }
      sections.push({ level, priority })
      continue
    }
    if (priority >= bestPriority) continue
    const candidate = titleCandidate(raw, minLength)
    if (candidate === null) continue
    const title = truncateTitle(candidate, maxLength)
    if (options.languageHint !== undefined && !matchesTitleLanguage(title, options.languageHint)) continue
    if (priority === 0) return title
    best = title
    bestPriority = priority
  }
  return best
}
