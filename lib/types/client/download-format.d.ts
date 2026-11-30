import { type ShareLocale } from './i18n.ts';
import type { LinkFormat } from './settings.ts';
export type DownloadFormat = 'markdown' | 'html';
export interface FormatMenuHandle {
    dispose(): void;
    update(locale: ShareLocale, disabled: boolean): void;
}
export declare function mountDownloadFormat(element: HTMLElement, onChange: (format: DownloadFormat) => void, initial?: DownloadFormat): FormatMenuHandle;
export declare function mountLinkFormat(element: HTMLElement, onChange: (format: LinkFormat) => void, initial?: LinkFormat): FormatMenuHandle;
//# sourceMappingURL=download-format.d.ts.map