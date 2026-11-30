// @vitest-environment jsdom

import { describe, expect, it } from 'vitest'
import type { ShareMessage } from '../src/client/content.ts'
import { createShareJsonl } from '../src/client/jsonl.ts'

function message(role: 'user' | 'assistant', turn: number, order: number, html: string): ShareMessage {
  const element = document.createElement('div')
  element.innerHTML = html
  return { elements: [element], omittedBefore: 0, order, role, turn }
}

const settings = { width: 'tablet' as const, fontSize: 'normal' as const, hideProcess: false }

describe('JSONL 导出', () => {
  it('首行写入元数据，之后每条消息一行，正文保持 Markdown', () => {
    const jsonl = createShareJsonl([
      message('user', 1, 2, '<p>问题</p><ul><li>列表项</li></ul>'),
      message('assistant', 1, 3, '<article><p>回答</p><pre><code class="language-ts">const a = 1</code></pre></article>'),
    ], 'zh', settings, { title: '测试会话', now: new Date('2026-11-30T09:00:00.000Z') })

    const lines = jsonl.trimEnd().split('\n')
    expect(lines).toHaveLength(3)
    const [meta] = lines as [string, ...string[]]
    expect(JSON.parse(meta)).toEqual({
      type: 'meta',
      version: 1,
      source: 'dsh-share',
      title: '测试会话',
      createdAt: '2026-11-30T09:00:00.000Z',
      groups: 1,
    })
    const [user, assistant] = lines.slice(1).map(line => JSON.parse(line))
    expect(user).toMatchObject({ type: 'message', role: 'user' })
    expect(user.content).toContain('问题')
    expect(user.content).toMatch(/-\s+列表项/)
    expect(assistant).toMatchObject({ type: 'message', role: 'assistant' })
    expect(assistant.content).toContain('回答')
    expect(assistant.content).toContain('```ts')
    expect(jsonl.endsWith('\n')).toBe(true)
  })

  it('无标题时省略 title，过程与摘要遵循同一可见性设置', () => {
    const reasoning = document.createElement('div')
    reasoning.dataset.chatFlowKind = 'assistant-step'
    reasoning.dataset.variant = 'think'
    reasoning.textContent = 'Think 过程'
    const answer = document.createElement('div')
    answer.dataset.chatFlowKind = 'assistant-step'
    answer.innerHTML = '<article><p>最终回答</p></article>'
    const jsonl = createShareJsonl([
      {
        elements: [reasoning, answer],
        omittedBefore: 0,
        order: 3,
        role: 'assistant',
        turn: 1,
      },
    ], 'en', { ...settings, hideProcess: true }, { now: new Date('2026-11-30T09:00:00.000Z') })

    const [meta, answerLine] = jsonl.trimEnd().split('\n').map(line => JSON.parse(line))
    expect(meta.title).toBeUndefined()
    expect(meta.groups).toBe(0)
    expect(answerLine.content).toContain('最终回答')
    expect(answerLine.content).not.toContain('Think')
  })

  it('每行都是独立可解析的 JSON 对象', () => {
    const jsonl = createShareJsonl([
      message('user', 1, 2, '<p>多行\n问题</p>'),
      message('assistant', 1, 3, '<p>多行\n回答</p>'),
    ], 'zh', settings)
    for (const line of jsonl.trimEnd().split('\n')) {
      expect(() => JSON.parse(line)).not.toThrow()
      expect(line).not.toContain('\n')
    }
  })
})
