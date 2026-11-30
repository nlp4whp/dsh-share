// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  copyText,
  saveShareFile,
  ShareLinkError,
  SHARE_SAVE_ROUTE,
} from '../src/client/share-link.ts'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function respond(status: number, payload: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  } as Response
}

describe('保存会话文件', () => {
  it('POST 内容与格式，返回 Host 的绝对路径', async () => {
    const fetcher = vi.fn(async () => respond(200, { path: '/Users/me/.dsh/share/dsh-a.jsonl', bytes: 12 }))
    const saved = await saveShareFile({ content: '{"a":1}\n', format: 'jsonl', title: 'a' }, fetcher)
    expect(saved).toEqual({ path: '/Users/me/.dsh/share/dsh-a.jsonl', bytes: 12 })
    expect(fetcher).toHaveBeenCalledWith(SHARE_SAVE_ROUTE, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content: '{"a":1}\n', format: 'jsonl', title: 'a' }),
    })
  })

  it('把 HTTP 状态映射为可区分的失败原因', async () => {
    await expect(saveShareFile({ content: 'x', format: 'jsonl' }, async () => respond(400, {})))
      .rejects.toMatchObject({ name: 'ShareLinkError', reason: 'invalid-request' })
    await expect(saveShareFile({ content: 'x', format: 'jsonl' }, async () => respond(413, {})))
      .rejects.toMatchObject({ reason: 'payload-too-large' })
    await expect(saveShareFile({ content: 'x', format: 'jsonl' }, async () => respond(415, {})))
      .rejects.toMatchObject({ reason: 'unsupported-media-type' })
    await expect(saveShareFile({ content: 'x', format: 'jsonl' }, async () => respond(500, {})))
      .rejects.toMatchObject({ reason: 'write-failed' })
  })

  it('网络失败、非 JSON 响应和缺失路径都明确失败', async () => {
    await expect(saveShareFile({ content: 'x', format: 'jsonl' }, async () => {
      throw new Error('offline')
    })).rejects.toBeInstanceOf(ShareLinkError)
    await expect(saveShareFile({ content: 'x', format: 'jsonl' }, async () => ({
      ok: true,
      status: 200,
      json: async () => { throw new Error('bad json') },
    } as unknown as Response))).rejects.toMatchObject({ reason: 'write-failed' })
    await expect(saveShareFile({ content: 'x', format: 'jsonl' }, async () => respond(200, { bytes: 1 })))
      .rejects.toMatchObject({ reason: 'write-failed' })
  })
})

describe('复制路径', () => {
  it('优先使用 Clipboard API', async () => {
    const writeText = vi.fn(async () => undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    expect(await copyText(document, '/tmp/dsh-a.jsonl')).toBe(true)
    expect(writeText).toHaveBeenCalledWith('/tmp/dsh-a.jsonl')
  })

  it('Clipboard API 不可用时退回 execCommand，并清理临时文本域', async () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined })
    const execCommand = vi.fn(() => true)
    Object.defineProperty(document, 'execCommand', { configurable: true, value: execCommand })
    expect(await copyText(document, '/tmp/dsh-a.jsonl')).toBe(true)
    expect(execCommand).toHaveBeenCalledWith('copy')
    expect(document.querySelector('textarea')).toBeNull()
  })

  it('两种方式都不可用时返回 false', async () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined })
    Object.defineProperty(document, 'execCommand', { configurable: true, value: undefined })
    expect(await copyText(document, '/tmp/dsh-a.jsonl')).toBe(false)
    expect(document.querySelector('textarea')).toBeNull()
  })
})
