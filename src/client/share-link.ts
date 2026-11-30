import type { LinkFormat } from './settings.ts'

/** Host 保存会话文件的路由，和 `src/index.ts` 的 `SHARE_SAVE_PATH` 一致。 */
export const SHARE_SAVE_ROUTE = '/dsh-share/save'

export interface SavedShareFile {
  bytes: number
  path: string
}

export type ShareSaveFailure =
  | 'invalid-request'
  | 'payload-too-large'
  | 'unsupported-media-type'
  | 'write-failed'
  | 'unreachable'

/** 保存失败时携带可区分的失败原因，供界面选择文案。 */
export class ShareLinkError extends Error {
  constructor(readonly reason: ShareSaveFailure, options?: ErrorOptions) {
    super(reason, options)
    this.name = 'ShareLinkError'
  }
}

export interface ShareSaveRequest {
  content: string
  format: LinkFormat
  title?: string
}

type Fetcher = (input: string, init?: RequestInit) => Promise<Response>

function failureOf(status: number): ShareSaveFailure {
  if (status === 400) return 'invalid-request'
  if (status === 413) return 'payload-too-large'
  if (status === 415) return 'unsupported-media-type'
  return 'write-failed'
}

/** 把会话正文交给 Host 落盘，返回文件绝对路径。 */
export async function saveShareFile(
  request: ShareSaveRequest,
  fetcher: Fetcher = (input, init) => fetch(input, init),
): Promise<SavedShareFile> {
  let response: Response
  try {
    response = await fetcher(SHARE_SAVE_ROUTE, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
    })
  } catch (error) {
    throw new ShareLinkError('unreachable', { cause: error })
  }
  if (!response.ok) throw new ShareLinkError(failureOf(response.status))

  let payload: unknown
  try {
    payload = await response.json()
  } catch (error) {
    throw new ShareLinkError('write-failed', { cause: error })
  }
  const value = payload as { bytes?: unknown, path?: unknown } | null
  if (typeof value?.path !== 'string' || value.path.length === 0) {
    throw new ShareLinkError('write-failed')
  }
  return {
    bytes: typeof value.bytes === 'number' && Number.isFinite(value.bytes) ? value.bytes : 0,
    path: value.path,
  }
}

/**
 * 复制纯文本。优先 Clipboard API；不可用时退回选中临时文本域并执行 copy，
 * 两者都失败时返回 false，由界面展示路径供手动复制。
 */
export async function copyText(document: Document, text: string): Promise<boolean> {
  const clipboard = document.defaultView?.navigator.clipboard
  if (clipboard?.writeText) {
    try {
      await clipboard.writeText(text)
      return true
    } catch {
      // 权限被拒绝时继续尝试旧接口。
    }
  }
  const body = document.body
  if (!body) return false
  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  area.setAttribute('aria-hidden', 'true')
  area.style.position = 'fixed'
  area.style.top = '-1000px'
  body.append(area)
  try {
    area.select()
    return typeof document.execCommand === 'function' && document.execCommand('copy')
  } catch {
    return false
  } finally {
    area.remove()
  }
}
