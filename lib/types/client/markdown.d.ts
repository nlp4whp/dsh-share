import type { ShareMessage } from './content.ts';
import type { ShareSettings } from './settings.ts';
/** 一条已转换的可见消息正文，供 Markdown 与 JSONL 导出共用。 */
export interface ShareMessageText {
    content: string;
    role: ShareMessage['role'];
}
/** 把所选问答转成与 PNG 相同的可见正文，保持原会话顺序。 */
export declare function createShareMessageTexts(messages: readonly ShareMessage[], locale: 'zh' | 'en', settings: ShareSettings): ShareMessageText[];
/** 将与 PNG 相同的可见内容导出为按原会话顺序排列的 GFM Markdown。 */
export declare function createShareMarkdown(messages: readonly ShareMessage[], locale: 'zh' | 'en', settings: ShareSettings): string;
//# sourceMappingURL=markdown.d.ts.map