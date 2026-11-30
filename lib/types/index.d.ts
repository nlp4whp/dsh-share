/**
 * dsh-share 的 Host 入口：把选择模式导出的会话写入本机文件，并回传绝对路径。
 *
 * 浏览器无法读写本机路径，因此由客户端 POST 内容，Host 负责落盘。路由挂在
 * DSH 的 `webServer` 上，并先经过 `connection` 的 Host/Origin 与登录信任校验；
 * 内容大小、格式和文件名都在这一侧校验，客户端传入的标题不会直接成为路径。
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Context } from '@deepseek-ai/cordis';
export declare const name = "dsh-share";
/** 客户端保存会话文件的路由。 */
export declare const SHARE_SAVE_PATH = "/dsh-share/save";
/** 单次写入上限；覆盖超长多轮会话，同时拒绝异常请求。 */
export declare const DEFAULT_MAX_BYTES: number;
/** 默认输出目录。 */
export declare const DEFAULT_SHARE_DIRECTORY: string;
/** 默认保留天数；0 表示不自动清理。 */
export declare const DEFAULT_RETENTION_DAYS = 7;
export type ShareFormat = 'jsonl' | 'markdown';
/** 插件配置；均可省略。 */
export interface Config {
    /** 文件输出目录，支持 `~`。默认 `~/.dsh/share`。 */
    directory?: string;
    /** 单次写入上限（字节），默认 16 MiB。 */
    maxBytes?: number;
    /** 分享文件保留天数，默认 7；设为 0 时不自动清理。 */
    retentionDays?: number;
}
/** Host 信任校验服务的最小接口。 */
export interface ShareConnection {
    requestRejection(request: {
        headers: IncomingMessage['headers'];
    }): 401 | 403 | undefined;
}
/** 保存路由接受的请求体。 */
export interface ShareSaveBody {
    content: string;
    format: ShareFormat;
    title?: string;
}
/** 展开 `~`，并把相对目录解析为绝对路径，保证返回给客户端的路径可直接使用。 */
export declare function resolveShareDirectory(directory?: string): string;
/** 与下载命名保持一致：清理跨平台非法字符、限制长度，无标题时使用时间。 */
export declare function createShareFilename(format: ShareFormat, title?: string, now?: Date): string;
/** 解析并校验客户端请求体；null 表示请求不可处理。 */
export declare function parseShareSaveBody(text: string, maxBytes?: number): ShareSaveBody | null;
/**
 * 删除目录中超过保留期的分享文件。只处理 `dsh-<标题>-<时间>.<jsonl|md>`，
 * 其他文件和目录不受影响；遇到单个删除失败时继续处理其余文件。
 */
export declare function pruneShareFiles(directory: string, retentionDays: number, now?: number): Promise<number>;
/** 生成保存路由处理器；连接信任校验、方法、媒体类型、大小和落盘都在这里。 */
export declare function createShareSaveHandler(connection: ShareConnection, config?: Config): (req: IncomingMessage, res: ServerResponse) => Promise<void>;
export declare function apply(ctx: Context, config?: Config): void;
//# sourceMappingURL=index.d.ts.map