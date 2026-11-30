import { mkdtemp, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  apply,
  createShareFilename,
  createShareSaveHandler,
  DEFAULT_MAX_BYTES,
  DEFAULT_RETENTION_DAYS,
  parseShareSaveBody,
  pruneShareFiles,
  resolveShareDirectory,
  SHARE_SAVE_PATH,
} from '../src/index.ts'

interface MockResponse extends ServerResponse {
  headers: Record<string, string>
  payload: string
}

function createResponse(): MockResponse {
  const response = {
    headers: {} as Record<string, string>,
    payload: '',
    statusCode: 200,
    setHeader(name: string, value: string) {
      response.headers[name.toLowerCase()] = String(value)
    },
    end(chunk?: string) {
      response.payload = chunk ?? ''
    },
  }
  return response as unknown as MockResponse
}

function createRequest(body: string, init: { contentType?: string, method?: string } = {}): IncomingMessage {
  return {
    method: init.method ?? 'POST',
    headers: { 'content-type': init.contentType ?? 'application/json' },
    resume() {},
    async *[Symbol.asyncIterator]() {
      yield Buffer.from(body)
    },
  } as unknown as IncomingMessage
}

const trusted = { requestRejection: () => undefined as 401 | 403 | undefined }
const untrusted = { requestRejection: () => 403 as 401 | 403 | undefined }

const directories: string[] = []

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'dsh-share-host-'))
  directories.push(directory)
  return directory
}

afterEach(async () => {
  await Promise.all(directories.splice(0).map(directory => rm(directory, { recursive: true, force: true })))
})

describe('Host 保存路由', () => {
  it('把请求内容写入配置目录并返回绝对路径、字节数和私密权限', async () => {
    const directory = await temporaryDirectory()
    const handler = createShareSaveHandler(trusted, { directory })
    const response = createResponse()
    const body = JSON.stringify({
      title: '测试/会话',
      format: 'jsonl',
      content: '{"type":"message"}\n',
    })

    await handler(createRequest(body), response)

    expect(response.statusCode).toBe(200)
    const payload = JSON.parse(response.payload) as { bytes: number, path: string }
    expect(payload.path.startsWith(`${directory}${sep}`)).toBe(true)
    expect(payload.path).toContain('dsh-测试 会话-')
    expect(payload.path.endsWith('.jsonl')).toBe(true)
    expect(payload.bytes).toBe(Buffer.byteLength('{"type":"message"}\n'))
    expect(await readFile(payload.path, 'utf8')).toBe('{"type":"message"}\n')
    if (process.platform !== 'win32') {
      expect((await stat(payload.path)).mode & 0o777).toBe(0o600)
    }
  })

  it('通过真实 HTTP 请求保存并回传路径', async () => {
    const directory = await temporaryDirectory()
    const handler = createShareSaveHandler(trusted, { directory })
    const server = createServer((req, res) => { void handler(req, res) })
    await new Promise<void>(resolve => { server.listen(0, '127.0.0.1', resolve) })
    try {
      const { port } = server.address() as AddressInfo
      const response = await fetch(`http://127.0.0.1:${port}${SHARE_SAVE_PATH}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ format: 'markdown', content: '# 对话分享\n' }),
      })
      expect(response.status).toBe(200)
      const payload = await response.json() as { bytes: number, path: string }
      expect(payload.path.endsWith('.md')).toBe(true)
      expect(await readFile(payload.path, 'utf8')).toBe('# 对话分享\n')
      expect(payload.bytes).toBe(Buffer.byteLength('# 对话分享\n'))
    } finally {
      await new Promise<void>(resolve => { server.close(() => resolve()) })
    }
  })

  it('保存后按保留天数清理旧分享文件，不碰其他文件', async () => {
    const directory = await temporaryDirectory()
    const now = Date.now()
    const oldTime = new Date(now - 10 * 24 * 60 * 60 * 1000)
    const recentTime = new Date(now - 2 * 24 * 60 * 60 * 1000)
    const oldJsonl = join(directory, 'dsh-old-20260101-000000.jsonl')
    const oldMarkdown = join(directory, 'dsh-old-20260101-000000.md')
    const recent = join(directory, 'dsh-recent-20261128-000000.jsonl')
    const unrelated = join(directory, 'notes.jsonl')
    const noTimestamp = join(directory, 'dsh-keep.md')
    for (const path of [oldJsonl, oldMarkdown, recent, unrelated, noTimestamp]) {
      await writeFile(path, 'x')
    }
    await utimes(oldJsonl, oldTime, oldTime)
    await utimes(oldMarkdown, oldTime, oldTime)
    await utimes(recent, recentTime, recentTime)

    const handler = createShareSaveHandler(trusted, { directory, retentionDays: 7 })
    const response = createResponse()
    await handler(createRequest(JSON.stringify({ format: 'jsonl', content: 'x' })), response)

    expect(response.statusCode).toBe(200)
    await expect(stat(oldJsonl)).rejects.toMatchObject({ code: 'ENOENT' })
    await expect(stat(oldMarkdown)).rejects.toMatchObject({ code: 'ENOENT' })
    expect((await stat(recent)).isFile()).toBe(true)
    expect((await stat(unrelated)).isFile()).toBe(true)
    expect((await stat(noTimestamp)).isFile()).toBe(true)
  })

  it('retentionDays 为 0 时保留所有分享文件', async () => {
    const directory = await temporaryDirectory()
    const oldPath = join(directory, 'dsh-old-20200101-000000.jsonl')
    await writeFile(oldPath, 'x')
    const old = new Date('2020-01-01T00:00:00.000Z')
    await utimes(oldPath, old, old)

    const handler = createShareSaveHandler(trusted, { directory, retentionDays: 0 })
    const response = createResponse()
    await handler(createRequest(JSON.stringify({ format: 'jsonl', content: 'x' })), response)
    expect(response.statusCode).toBe(200)
    expect((await stat(oldPath)).isFile()).toBe(true)
  })

  it('信任校验失败时不落盘', async () => {
    const directory = await temporaryDirectory()
    const handler = createShareSaveHandler(untrusted, { directory })
    const response = createResponse()
    await handler(createRequest(JSON.stringify({ format: 'jsonl', content: 'x' })), response)
    expect(response.statusCode).toBe(403)
    expect(response.payload).toBe('')
  })

  it('拒绝非 POST、非 JSON、非法格式和超大请求', async () => {
    const directory = await temporaryDirectory()
    const handler = createShareSaveHandler(trusted, { directory, maxBytes: 32 })
    const valid = JSON.stringify({ format: 'jsonl', content: 'x' })

    const method = createResponse()
    await handler(createRequest(valid, { method: 'GET' }), method)
    expect(method.statusCode).toBe(405)
    expect(method.headers.allow).toBe('POST')

    const media = createResponse()
    await handler(createRequest(valid, { contentType: 'text/plain' }), media)
    expect(media.statusCode).toBe(415)
    expect(JSON.parse(media.payload)).toEqual({ code: 'unsupported-media-type' })

    const format = createResponse()
    await handler(createRequest(JSON.stringify({ format: 'html', content: 'x' })), format)
    expect(format.statusCode).toBe(400)

    const large = createResponse()
    await handler(createRequest(JSON.stringify({ format: 'jsonl', content: 'x'.repeat(64) })), large)
    expect(large.statusCode).toBe(413)
    expect(JSON.parse(large.payload)).toEqual({ code: 'payload-too-large' })
  })
})

describe('分享文件清理', () => {
  it('默认保留 7 天，按注入时间删除过期文件', async () => {
    const directory = await temporaryDirectory()
    const now = Date.parse('2026-11-30T12:00:00.000Z')
    const expired = join(directory, 'dsh-expired-20261101-000000.md')
    const fresh = join(directory, 'dsh-fresh-20261129-000000.jsonl')
    await writeFile(expired, 'x')
    await writeFile(fresh, 'x')
    await utimes(expired, new Date(now - (DEFAULT_RETENTION_DAYS + 1) * 86_400_000), new Date(now - (DEFAULT_RETENTION_DAYS + 1) * 86_400_000))
    await utimes(fresh, new Date(now - 86_400_000), new Date(now - 86_400_000))

    expect(await pruneShareFiles(directory, DEFAULT_RETENTION_DAYS, now)).toBe(1)
    await expect(stat(expired)).rejects.toMatchObject({ code: 'ENOENT' })
    expect((await stat(fresh)).isFile()).toBe(true)
  })

  it('目录不存在或未开启保留期时直接返回 0', async () => {
    expect(await pruneShareFiles(join(tmpdir(), 'dsh-share-missing'), 7, Date.now())).toBe(0)
    const directory = await temporaryDirectory()
    expect(await pruneShareFiles(directory, 0, Date.now())).toBe(0)
  })
})

describe('Host 路径与校验', () => {
  it('默认目录为 ~/.dsh/share，支持 ~ 与自定义绝对路径', () => {
    expect(resolveShareDirectory()).toBe(join(homedir(), '.dsh', 'share'))
    expect(resolveShareDirectory('   ')).toBe(join(homedir(), '.dsh', 'share'))
    expect(resolveShareDirectory('~')).toBe(homedir())
    expect(resolveShareDirectory('~/exports')).toBe(join(homedir(), 'exports'))
    expect(resolveShareDirectory('/tmp/share')).toBe('/tmp/share')
    expect(resolveShareDirectory('relative-exports')).toBe(resolve('relative-exports'))
  })

  it('文件名清理非法字符、限制长度并在无标题时使用时间', () => {
    const now = new Date(2026, 10, 30, 17, 5, 9)
    expect(createShareFilename('jsonl', '我的/会话: 标题', now)).toBe('dsh-我的 会话 标题-20261130-170509.jsonl')
    expect(createShareFilename('markdown', undefined, now)).toBe('dsh-20261130-170509.md')
    const long = createShareFilename('jsonl', '会'.repeat(200), now)
    expect(Buffer.byteLength(long.split('-2026')[0]!.slice(4))).toBeLessThanOrEqual(120)
  })

  it('请求体必须是带格式和非空内容的 JSON 对象', () => {
    expect(parseShareSaveBody('{"format":"jsonl","content":"x","title":"t"}'))
      .toEqual({ format: 'jsonl', content: 'x', title: 't' })
    expect(parseShareSaveBody('{"format":"jsonl","content":"x"}')).toEqual({ format: 'jsonl', content: 'x' })
    expect(parseShareSaveBody('not json')).toBeNull()
    expect(parseShareSaveBody('{"format":"html","content":"x"}')).toBeNull()
    expect(parseShareSaveBody('{"format":"jsonl","content":""}')).toBeNull()
    expect(parseShareSaveBody('{"format":"jsonl","content":"x","title":1}')).toBeNull()
    expect(parseShareSaveBody('{"format":"jsonl","content":"' + 'x'.repeat(64) + '"}', 32)).toBeNull()
    expect(parseShareSaveBody(JSON.stringify({ format: 'jsonl', content: 'x'.repeat(DEFAULT_MAX_BYTES) }))).toBeNull()
  })
})

describe('Host 插件注册', () => {
  it('仅在 webServer 与 connection 可用时注册保存路由', () => {
    const routes: { kind: string, path: string }[] = []
    const effect = vi.fn((callback: () => unknown) => callback())
    const scope = {
      effect,
      webServer: { register: (route: { kind: string, path: string }) => { routes.push(route); return () => undefined } },
      connection: trusted,
    }
    const inject = vi.fn((_deps: string[], callback: (context: unknown) => void) => callback(scope))
    apply({ inject } as unknown as Context, {})
    expect(inject).toHaveBeenCalledWith(['webServer', 'connection'], expect.any(Function))
    expect(effect).toHaveBeenCalledOnce()
    expect(routes[0]).toMatchObject({ kind: 'exact', path: SHARE_SAVE_PATH })
  })
})
