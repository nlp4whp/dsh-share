import type { ShareMessage } from './content.ts';
import type { ShareSettings } from './settings.ts';
export interface ShareJsonlOptions {
    /** 会话标题，写入首行元数据。 */
    title?: string;
    /** 导出时间；测试可注入固定时间。 */
    now?: Date;
}
/**
 * 导出为一行一个 JSON 对象的 JSONL：首行是元数据，之后每条可见消息一行。
 * 正文与 Markdown 导出一致，其他本地应用可直接按行读取。
 */
export declare function createShareJsonl(messages: readonly ShareMessage[], locale: 'zh' | 'en', settings: ShareSettings, options?: ShareJsonlOptions): string;
//# sourceMappingURL=jsonl.d.ts.map