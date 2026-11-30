import type { LinkFormat } from './settings.ts';
/** Host 保存会话文件的路由，和 `src/index.ts` 的 `SHARE_SAVE_PATH` 一致。 */
export declare const SHARE_SAVE_ROUTE = "/dsh-share/save";
export interface SavedShareFile {
    bytes: number;
    path: string;
}
export type ShareSaveFailure = 'invalid-request' | 'payload-too-large' | 'unsupported-media-type' | 'write-failed' | 'unreachable';
/** 保存失败时携带可区分的失败原因，供界面选择文案。 */
export declare class ShareLinkError extends Error {
    readonly reason: ShareSaveFailure;
    constructor(reason: ShareSaveFailure, options?: ErrorOptions);
}
export interface ShareSaveRequest {
    content: string;
    format: LinkFormat;
    title?: string;
}
type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;
/** 把会话正文交给 Host 落盘，返回文件绝对路径。 */
export declare function saveShareFile(request: ShareSaveRequest, fetcher?: Fetcher): Promise<SavedShareFile>;
/**
 * 复制纯文本。优先 Clipboard API；不可用时退回选中临时文本域并执行 copy，
 * 两者都失败时返回 false，由界面展示路径供手动复制。
 */
export declare function copyText(document: Document, text: string): Promise<boolean>;
export {};
//# sourceMappingURL=share-link.d.ts.map