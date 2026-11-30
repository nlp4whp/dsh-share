import { createElement, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { IconChevronDownOutlineRegular, Menu } from '@deepseek-ai/dsh-client-ui-primitives'
import { t, type ShareLocale } from './i18n.ts'
import type { LinkFormat } from './settings.ts'

export type DownloadFormat = 'markdown' | 'html'

interface FormatOption<T extends string> {
  id: T
  label: string
}

interface FormatMenuProps<T extends string> {
  ariaLabel(locale: ShareLocale, format: T): string
  disabled: boolean
  initial: T
  items: readonly FormatOption<T>[]
  locale: ShareLocale
  onChange(format: T): void
}

/** 复用宿主菜单的定位、选中标记和键盘操作。 */
function FormatMenu<T extends string>({
  ariaLabel, disabled, initial, items, locale, onChange,
}: FormatMenuProps<T>) {
  const [format, setFormat] = useState<T>(initial)
  const [open, setOpen] = useState(false)
  useEffect(() => { if (disabled) setOpen(false) }, [disabled])
  const current = items.find(item => item.id === format) ?? items[0]
  return createElement(Menu, {
    open: open && !disabled,
    side: 'top',
    align: 'end',
    portal: true,
    selectedId: format,
    items,
    onClose: () => setOpen(false),
    onSelect: id => {
      if (disabled || !items.some(item => item.id === id)) return
      setFormat(id as T)
      setOpen(false)
      onChange(id as T)
    },
    anchor: createElement('button', {
      type: 'button',
      disabled,
      'data-dsh-share-format-trigger': '',
      'aria-label': ariaLabel(locale, format),
      'aria-haspopup': 'menu',
      'aria-expanded': open && !disabled,
      onClick: () => setOpen(value => !value),
    }, current?.label ?? format, createElement(IconChevronDownOutlineRegular, { size: 14 })),
  })
}

export interface FormatMenuHandle {
  dispose(): void
  update(locale: ShareLocale, disabled: boolean): void
}

interface FormatMenuOptions<T extends string> {
  ariaLabel(locale: ShareLocale, format: T): string
  initial: T
  items: readonly FormatOption<T>[]
}

/** 在独立节点挂载宿主React菜单，仅在输入变化时更新，避免观察器回环。 */
function mountFormatMenu<T extends string>(
  element: HTMLElement,
  options: FormatMenuOptions<T>,
  onChange: (format: T) => void,
): FormatMenuHandle {
  const root = createRoot(element)
  let previous = ''
  return {
    update(locale, disabled) {
      const key = `${locale}:${disabled}:${options.initial}`
      if (key === previous) return
      previous = key
      root.render(createElement(FormatMenu, { ...options, locale, disabled, onChange }))
    },
    dispose() { root.unmount() },
  }
}

export function mountDownloadFormat(
  element: HTMLElement,
  onChange: (format: DownloadFormat) => void,
  initial: DownloadFormat = 'markdown',
): FormatMenuHandle {
  return mountFormatMenu(element, {
    initial,
    items: [{ id: 'markdown', label: 'Markdown' }, { id: 'html', label: 'HTML' }],
    ariaLabel: (locale, format) =>
      `${t(locale).downloadFormat}: ${format === 'html' ? 'HTML' : 'Markdown'}`,
  }, onChange)
}

export function mountLinkFormat(
  element: HTMLElement,
  onChange: (format: LinkFormat) => void,
  initial: LinkFormat = 'jsonl',
): FormatMenuHandle {
  return mountFormatMenu(element, {
    initial,
    items: [{ id: 'jsonl', label: 'JSONL' }, { id: 'markdown', label: 'Markdown' }],
    ariaLabel: (locale, format) =>
      `${t(locale).linkFormat}: ${format === 'jsonl' ? 'JSONL' : 'Markdown'}`,
  }, onChange)
}
