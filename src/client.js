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
        --accent: var(--dsw-alias-brand-primary);
        --success: var(--dsw-alias-state-success-primary);
        --wash: color-mix(in srgb, var(--accent) 8%, transparent);
        --line: color-mix(in srgb, var(--accent) 19%, transparent);
        container: dts-card / inline-size; box-sizing: border-box; width: 100%; min-width: 0;
        margin: 6px 0; border-radius: 15px; border: 1px solid var(--line);
        background: linear-gradient(112deg, var(--wash), transparent 60%), var(--dsw-alias-bg-base);
        color: var(--dsw-alias-label-secondary); font-size: var(--dsh-content-font-size-secondary, 13px); line-height: 1.5;
      }
      .dts-note summary {
        display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 12px;
        padding: 11px 14px; position: relative; isolation: isolate; border-radius: inherit;
        cursor: pointer; list-style: none; user-select: none;
      }
      .dts-note summary::before {
        content: ''; position: absolute; z-index: -1; inset: 0 0 0 auto; width: 26%; border-radius: inherit;
        background: radial-gradient(circle, var(--line) 1px, transparent 1.25px) center / 8px 8px;
        mask-image: linear-gradient(90deg, transparent, black); pointer-events: none;
      }
      .dts-note summary::-webkit-details-marker { display: none }
      .dts-note summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px }
      .dts-note .dts-emblem {
        display: grid; place-items: center; width: 38px; height: 40px; color: var(--accent);
        border: 1px solid var(--line); border-radius: 12px; transform: rotate(-5deg);
        background: linear-gradient(145deg, var(--dsw-alias-bg-base), var(--wash)); box-shadow: 3px 3px 0 var(--line);
      }
      .dts-note .dts-meta, .dts-note .dts-source { display: flex; align-items: center; gap: 5px }
      .dts-note .dts-meta { flex-wrap: wrap; font-size: .9em; font-weight: 550 }
      .dts-note .dts-check { color: var(--success) }
      .dts-note .dts-source {
        border-radius: 20px; padding: 1px 8px; margin-inline-start: 3px; background: var(--wash);
        color: color-mix(in srgb, var(--accent) 65%, var(--ink));
      }
      .dts-note .dts-preview {
        display: block; margin-top: 3px; color: var(--ink); font-size: 1.1em; font-weight: 650;
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
      .dts-note[open] .dts-preview { display: none }
      .dts-note .dts-arrow { padding: 4px; box-sizing: content-box; border-radius: 50%; background: var(--dsw-alias-bg-base) }
      .dts-note summary:hover .dts-arrow, .dts-note[open] .dts-arrow { color: var(--accent); box-shadow: 0 0 0 1px var(--line) }
      .dts-note[open] .dts-arrow { transform: rotate(180deg) }
      @media (prefers-reduced-motion: no-preference) {
        .dts-note .dts-arrow, .dts-note .dts-emblem { transition: transform .18s ease }
        .dts-note summary:hover .dts-emblem { transform: rotate(0) }
      }
      .dts-note .dts-change {
        display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); gap: 8px;
        margin: 0 12px 12px; padding-top: 10px; border-top: 1px dashed var(--line);
      }
      .dts-note dl { margin: 0; padding: 9px 12px; border: 1px solid var(--line); border-radius: 10px; overflow-wrap: anywhere }
      .dts-note dt { font-size: .88em; font-weight: 550 }
      .dts-note dd { margin: 4px 0 0 }
      .dts-note .dts-after { background: var(--wash); border-inline-start: 3px solid var(--accent) }
      .dts-note .dts-after dd { color: var(--ink); font-weight: 650 }
      .dts-note .dts-flow { align-self: center; justify-self: center; color: var(--accent) }
      @container dts-card (max-width: 460px) {
        .dts-note .dts-change { grid-template-columns: minmax(0, 1fr); gap: 4px }
        .dts-note .dts-flow { transform: rotate(90deg) }
      }
      @container dts-card (max-width: 320px) {
        .dts-note summary { padding: 9px 10px; grid-template-columns: minmax(0, 1fr) auto; gap: 6px }
        .dts-note .dts-emblem { display: none }
      }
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
          const sourceIcon = source === 'llm'
            ? 'M10 3l2.3 6.7L19 12l-6.7 2.3L10 21l-2.3-6.7L1 12l6.7-2.3ZM19 2v6m-3-3h6'
            : 'M5 3h14v18H5zM8 8h8M8 12h8M8 16h4'
          return h('details', { className: 'dts-note' },
            h('summary', null,
              h('span', { className: 'dts-emblem' },
                icon('dts-bookmark', 24, 'M12 3H6a2 2 0 0 0-2 2v16l7-4 7 4v-9M8 8h4m-4 4h6M18 1l1.4 3.6L23 6l-3.6 1.4L18 11l-1.4-3.6L13 6l3.6-1.4Z')),
              h('span', null,
                h('span', { className: 'dts-meta' },
                  icon('dts-check', 15, 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM8 12l3 3 5-6'),
                  h('span', null, zh ? '标题已更新' : 'Title updated'),
                  h('span', { className: 'dts-source' }, icon('dts-origin', 13, sourceIcon), origin)),
                h('bdi', { className: 'dts-preview', title }, title)),
              icon('dts-arrow', 15, 'M6 9l6 6 6-6')),
            h('div', { className: 'dts-change' },
              h('dl', null,
                h('dt', null, zh ? '原标题' : 'Before'),
                h('dd', null, h('bdi', null, previous || (zh ? '未命名' : 'Untitled')))),
              icon('dts-flow', 18, 'M3 12h17m-6-6 6 6-6 6'),
              h('dl', { className: 'dts-after' },
                h('dt', null, zh ? '新标题' : 'After'),
                h('dd', null, h('bdi', null, title)))))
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
