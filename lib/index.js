import { mkdir, readdir, stat, unlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
//#region src/index.ts
/**
* dsh-share 的 Host 入口：把选择模式导出的会话写入本机文件，并回传绝对路径。
*
* 浏览器无法读写本机路径，因此由客户端 POST 内容，Host 负责落盘。路由挂在
* DSH 的 `webServer` 上，并先经过 `connection` 的 Host/Origin 与登录信任校验；
* 内容大小、格式和文件名都在这一侧校验，客户端传入的标题不会直接成为路径。
*/
const name = "dsh-share";
/** 客户端保存会话文件的路由。 */
const SHARE_SAVE_PATH = "/dsh-share/save";
/** 单次写入上限；覆盖超长多轮会话，同时拒绝异常请求。 */
const DEFAULT_MAX_BYTES = 16777216;
/** 默认输出目录。 */
const DEFAULT_SHARE_DIRECTORY = join(".dsh", "share");
/** 默认保留天数；0 表示不自动清理。 */
const DEFAULT_RETENTION_DAYS = 7;
/** 只清理插件自己生成的文件，避免误删同目录的其他内容。 */
const SHARE_FILE_PATTERN = /^dsh-(?:.*-)?\d{8}-\d{6}\.(?:jsonl|md)$/;
const FORMAT_EXTENSIONS = {
	jsonl: "jsonl",
	markdown: "md"
};
/** 展开 `~`，并把相对目录解析为绝对路径，保证返回给客户端的路径可直接使用。 */
function resolveShareDirectory(directory) {
	const configured = typeof directory === "string" ? directory.trim() : "";
	if (!configured) return join(homedir(), DEFAULT_SHARE_DIRECTORY);
	if (configured === "~") return homedir();
	if (configured.startsWith("~/")) return join(homedir(), configured.slice(2));
	return resolve(configured);
}
/** 与下载命名保持一致：清理跨平台非法字符、限制长度，无标题时使用时间。 */
function createShareFilename(format, title, now = /* @__PURE__ */ new Date()) {
	const clean = (title ?? "").normalize("NFC").replace(/[<>:"/\\|?*\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim().replace(/^[. ]+|[. ]+$/g, "");
	let safe = "";
	let bytes = 0;
	for (const character of clean) {
		const size = Buffer.byteLength(character);
		if (bytes + size > 120) break;
		safe += character;
		bytes += size;
	}
	safe = safe.replace(/[. ]+$/g, "");
	const pad = (value) => String(value).padStart(2, "0");
	const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
	return `dsh-${safe ? `${safe}-${stamp}` : stamp}.${FORMAT_EXTENSIONS[format]}`;
}
/** 解析并校验客户端请求体；null 表示请求不可处理。 */
function parseShareSaveBody(text, maxBytes = DEFAULT_MAX_BYTES) {
	if (Buffer.byteLength(text) > maxBytes) return null;
	let value;
	try {
		value = JSON.parse(text);
	} catch {
		return null;
	}
	if (typeof value !== "object" || value === null) return null;
	const { content, format, title } = value;
	if (format !== "jsonl" && format !== "markdown") return null;
	if (typeof content !== "string" || content.length === 0) return null;
	if (typeof title !== "undefined" && typeof title !== "string") return null;
	return {
		content,
		format,
		...title === void 0 ? {} : { title }
	};
}
/**
* 删除目录中超过保留期的分享文件。只处理 `dsh-<标题>-<时间>.<jsonl|md>`，
* 其他文件和目录不受影响；遇到单个删除失败时继续处理其余文件。
*/
async function pruneShareFiles(directory, retentionDays, now = Date.now()) {
	if (!Number.isFinite(retentionDays) || retentionDays <= 0) return 0;
	const cutoff = now - retentionDays * 24 * 60 * 60 * 1e3;
	let entries;
	try {
		entries = await readdir(directory, { withFileTypes: true });
	} catch {
		return 0;
	}
	let removed = 0;
	for (const entry of entries) {
		if (!entry.isFile() || !SHARE_FILE_PATTERN.test(entry.name)) continue;
		const path = join(directory, entry.name);
		try {
			if ((await stat(path)).mtimeMs >= cutoff) continue;
			await unlink(path);
			removed += 1;
		} catch {}
	}
	return removed;
}
function sendJson(res, status, payload) {
	res.statusCode = status;
	res.setHeader("content-type", "application/json; charset=utf-8");
	res.setHeader("cache-control", "no-store");
	res.end(JSON.stringify(payload));
}
/** 收集有大小上限的请求体；超限时排空剩余数据并返回 null。 */
async function readBoundedBody(req, maxBytes) {
	const chunks = [];
	let size = 0;
	for await (const chunk of req) {
		size += chunk.byteLength;
		if (size > maxBytes) {
			req.resume();
			return null;
		}
		chunks.push(chunk);
	}
	return Buffer.concat(chunks, size).toString("utf8");
}
/** 生成保存路由处理器；连接信任校验、方法、媒体类型、大小和落盘都在这里。 */
function createShareSaveHandler(connection, config = {}) {
	const directory = resolveShareDirectory(config.directory);
	const maxBytes = Number.isFinite(config.maxBytes) && (config.maxBytes ?? 0) > 0 ? Math.floor(config.maxBytes) : DEFAULT_MAX_BYTES;
	const retentionDays = Number.isFinite(config.retentionDays) ? config.retentionDays : 7;
	return async (req, res) => {
		const rejection = connection.requestRejection(req);
		if (rejection !== void 0) {
			res.statusCode = rejection;
			res.end();
			return;
		}
		if (req.method !== "POST") {
			res.statusCode = 405;
			res.setHeader("allow", "POST");
			res.end();
			return;
		}
		if (!String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
			sendJson(res, 415, { code: "unsupported-media-type" });
			return;
		}
		const text = await readBoundedBody(req, maxBytes);
		if (text === null) {
			sendJson(res, 413, { code: "payload-too-large" });
			return;
		}
		const body = parseShareSaveBody(text, maxBytes);
		if (body === null) {
			sendJson(res, 400, { code: "invalid-request" });
			return;
		}
		const absolutePath = join(directory, createShareFilename(body.format, body.title));
		const bytes = Buffer.byteLength(body.content);
		try {
			await mkdir(directory, {
				recursive: true,
				mode: 448
			});
			await writeFile(absolutePath, body.content, {
				encoding: "utf8",
				mode: 384
			});
		} catch (error) {
			console.warn("[dsh-share] Failed to write shared conversation", error);
			sendJson(res, 500, { code: "write-failed" });
			return;
		}
		try {
			await pruneShareFiles(directory, retentionDays);
		} catch {}
		sendJson(res, 200, {
			path: absolutePath,
			bytes
		});
	};
}
function apply(ctx, config = {}) {
	const directory = typeof config?.directory === "string" ? config.directory : void 0;
	const maxBytes = typeof config?.maxBytes === "number" ? config.maxBytes : void 0;
	const retentionDays = typeof config?.retentionDays === "number" ? config.retentionDays : void 0;
	ctx.inject(["webServer", "connection"], (scope) => {
		const services = scope;
		if (!services.webServer || !services.connection) return;
		const handler = createShareSaveHandler(services.connection, {
			directory,
			maxBytes,
			retentionDays
		});
		scope.effect(() => services.webServer.register({
			kind: "exact",
			path: SHARE_SAVE_PATH,
			handler
		}), `dsh-share: POST ${SHARE_SAVE_PATH}`);
	});
}
//#endregion
export { DEFAULT_MAX_BYTES, DEFAULT_RETENTION_DAYS, DEFAULT_SHARE_DIRECTORY, SHARE_SAVE_PATH, apply, createShareFilename, createShareSaveHandler, name, parseShareSaveBody, pruneShareFiles, resolveShareDirectory };
