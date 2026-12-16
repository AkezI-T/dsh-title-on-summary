window.__ModuleLoader__.load({
  id: 'dsh-title-on-summary',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const kind = 'dsh-title-on-summary-updated'
    const definition = {
      kind, target: 'chat',
      match(event) {
        if (event.type !== 'dsh-title-on-summary/updated') return null
        const data = event.data
        if (typeof data?.title !== 'string' || !data.title || typeof data.previous !== 'string') return null
        if (data.source !== 'llm' && data.source !== 'local') return null
        return { id: String(event.seq), role: 'start' }
      },
      start: (_, { event }) => event,
      update: context => context.state,
      buildViewNode({ key, id, start, state }) {
        if (!state) return null
        return {
          key, kind, id, target: 'chat', anchorSeq: state.seq,
          location: start?.location ?? { kind: 'unresolved' },
          visibility: 'visible', data: state.data,
        }
      },
    }

    const css = `
      .dts-note {
        --ink: var(--dsw-alias-label-primary);
        --accent: var(--dsw-alias-state-business-primary);
        --wash: color-mix(in srgb, var(--accent) 10%, transparent);
        box-sizing: border-box; max-width: 100%; margin: 5px 0; border-radius: 12px;
        color: var(--dsw-alias-label-secondary); border: 1px solid color-mix(in srgb, var(--accent) 20%, transparent);
        background: linear-gradient(110deg, var(--wash), transparent 85%), var(--dsw-alias-bg-base);
        font-size: var(--dsh-content-font-size-secondary, 13px); line-height: 1.55;
      }
      .dts-note summary {
        display: flex; align-items: center; gap: 9px; padding: 8px 12px; border-radius: inherit;
        cursor: pointer; list-style: none; user-select: none;
      }
      .dts-note summary::-webkit-details-marker { display: none }
      .dts-note summary:hover { background: var(--wash) }
      .dts-note summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px }
      .dts-note svg { flex: none }
      .dts-note .dts-tag { padding: 5px; border-radius: 8px; color: var(--accent); background: var(--wash); box-sizing: content-box }
      .dts-note .dts-label { flex: none; font-size: .92em }
      .dts-note .dts-preview { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis }
      .dts-note .dts-preview, .dts-note dd:last-child { color: var(--ink); font-weight: 600 }
      .dts-note .dts-arrow { margin-inline-start: auto }
      .dts-note[open] .dts-arrow { transform: rotate(180deg) }
      .dts-note[open] .dts-preview, .dts-note:not([open]) .dts-source { display: none }
      .dts-note .dts-source { margin-inline-start: auto; border-radius: 99px; padding: 2px 9px; font-size: .87em; background: var(--wash) }
      .dts-note[open] .dts-arrow { margin-inline-start: 0 }
      .dts-note dl { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 6px 14px;
        margin: 0 14px 12px; border-top: 1px solid var(--wash); padding-top: 10px }
      .dts-note dt { font-size: .92em }
      .dts-note dd { margin: 0; overflow-wrap: anywhere }
      @media (prefers-reduced-motion: no-preference) { .dts-note .dts-arrow { transition: transform .16s ease } }
    `

    function icon(className, size, d) {
      return h('svg', { className, width: size, height: size, viewBox: '0 0 24 24',
        fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round',
        strokeLinejoin: 'round', 'aria-hidden': true }, h('path', { d }))
    }

    return {
      name: 'dsh-title-on-summary',
      inject: ['slots', 'uiConversation', 'locale'],
      apply(ctx) {
        const subscribe = fn => ctx.locale.subscribe(fn)
        const snapshot = () => ctx.locale.getSnapshot()
        function TitleNote({ node }) {
          const { title, previous, source } = node.data
          const { active } = React.useSyncExternalStore(subscribe, snapshot)
          const zh = active.startsWith('zh')
          const origin = source === 'llm' ? (zh ? '模型生成' : 'AI generated') : (zh ? '本地提取' : 'Local extraction')
          return h('details', { className: 'dts-note' },
            h('summary', null,
              icon('dts-tag', 17, 'M3 4a1 1 0 0 1 1-1h8l9 9a1.5 1.5 0 0 1 0 2l-7 7a1.5 1.5 0 0 1-2 0l-9-9ZM7 7h.1M9 13l2.5 2.5L16 11'),
              h('span', { className: 'dts-label' }, zh ? '标题已更新' : 'Title updated'),
              h('bdi', { className: 'dts-preview', title }, title),
              h('span', { className: 'dts-source' }, origin),
              icon('dts-arrow', 15, 'M6 9l6 6 6-6')),
            h('dl', null,
              h('dt', null, zh ? '原标题' : 'Before'),
              h('dd', null, h('bdi', null, previous || (zh ? '未命名' : 'Untitled'))),
              h('dt', null, zh ? '新标题' : 'After'),
              h('dd', null, h('bdi', null, title))))
        }

        ctx.effect(() => {
          const style = document.createElement('style')
          style.textContent = css
          document.head.appendChild(style)
          return () => style.remove()
        })
        ctx.uiConversation.events.register(definition)
        ctx.slots.inject('conversation.chat.node', () => ctx.slots.register({
          name: 'conversation.chat.node', key: kind,
        }, TitleNote))
      },
    }
  },
})
