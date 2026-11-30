import type { ShareMessage } from './content.ts'
import { createShareMessageTexts } from './markdown.ts'
import type { ShareSettings } from './settings.ts'

export interface ShareJsonlOptions {
  /** 会话标题，写入首行元数据。 */
  title?: string
  /** 导出时间；测试可注入固定时间。 */
  now?: Date
}

/**
 * 导出为一行一个 JSON 对象的 JSONL：首行是元数据，之后每条可见消息一行。
 * 正文与 Markdown 导出一致，其他本地应用可直接按行读取。
 */
export function createShareJsonl(
  messages: readonly ShareMessage[],
  locale: 'zh' | 'en',
  settings: ShareSettings,
  options: ShareJsonlOptions = {},
): string {
  const texts = createShareMessageTexts(messages, locale, settings)
  const title = options.title?.trim()
  const meta = {
    type: 'meta' as const,
    version: 1,
    source: 'dsh-share',
    ...(title ? { title } : {}),
    createdAt: (options.now ?? new Date()).toISOString(),
    groups: texts.filter(text => text.role === 'user').length,
  }
  const lines = [JSON.stringify(meta)]
  for (const text of texts) {
    lines.push(JSON.stringify({ type: 'message' as const, role: text.role, content: text.content }))
  }
  return `${lines.join('\n')}\n`
}
