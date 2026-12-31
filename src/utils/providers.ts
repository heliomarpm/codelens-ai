// Chamadas a provedores de IA por API (sem dependência do VS Code, para poder ser testado).

export type Protocol = "openai" | "anthropic";
export type ApiProviderId = "anthropic" | "openai" | "gemini" | "deepseek" | "groq" | "openrouter" | "cerebras" | "codestral" | "mistral" | "ollama" | "custom";

export interface ProviderPreset {
	label: string;
	protocol: Protocol;
	baseUrl: string;
	needsKey: boolean;
}

export const PRESETS: Record<ApiProviderId, ProviderPreset> = {
	anthropic: { label: "Anthropic", protocol: "anthropic", baseUrl: "https://api.anthropic.com", needsKey: true },
	openai: { label: "OpenAI", protocol: "openai", baseUrl: "https://api.openai.com/v1", needsKey: true },
	gemini: {
		label: "Gemini API",
		protocol: "openai",
		baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai/",
		needsKey: true,
	},
	deepseek: { label: "DeepSeek", protocol: "openai", baseUrl: "https://api.deepseek.com", needsKey: true },
	groq: { label: "Groq", protocol: "openai", baseUrl: "https://api.groq.com/openai/v1", needsKey: true },
	openrouter: { label: "OpenRouter", protocol: "openai", baseUrl: "https://openrouter.ai/api/v1", needsKey: true },
	cerebras: { label: "Cerebras", protocol: "openai", baseUrl: "https://api.cerebras.ai/v1", needsKey: true },
	codestral: { label: "Codestral", protocol: "openai", baseUrl: "https://codestral.mistral.ai/v1", needsKey: true },
	mistral: { label: "Mistral", protocol: "openai", baseUrl: "https://api.mistral.ai/v1", needsKey: true },
	ollama: { label: "Ollama (local)", protocol: "openai", baseUrl: "http://localhost:11434/v1", needsKey: false },
	custom: { label: "Outro (compatível)", protocol: "openai", baseUrl: "", needsKey: false },
};

export interface ProviderTarget {
	protocol: Protocol;
	baseUrl: string;
	apiKey?: string;
}

export type ReasoningEffort = "low" | "medium" | "high";

export interface ProviderCall extends ProviderTarget {
	model: string;
	maxTokens: number;
	reasoningEffort?: ReasoningEffort;
}

const REASONING_MODEL_RE = /(?:^|\/)(o[134](?:[-_.]|$)|gpt-5(?:[-_.]|$)|deepseek-r1|deepseek-reasoner)/i;

export function supportsReasoningEffort(model: string): boolean {
	return REASONING_MODEL_RE.test(model.trim());
}

export type ErrorCode = "auth" | "quota" | "model" | "network" | "timeout" | "truncated" | "cancelled" | "config" | "http";

export class ProviderError extends Error {
	constructor(
		message: string,
		public readonly code: ErrorCode,
		public readonly status?: number
	) {
		super(message);
		this.name = "ProviderError";
	}
}

export interface FetchResponse {
	ok: boolean;
	status: number;
	text(): Promise<string>;
}
export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<FetchResponse>;

const defaultFetch: FetchLike = (url, init) => (globalThis as { fetch: FetchLike }).fetch(url, init);

export interface RequestOptions {
	signal?: AbortSignal;
	timeoutMs?: number;
	fetchImpl?: FetchLike;
}

const ANTHROPIC_VERSION = "2023-06-01";
const joinUrl = (base: string, path: string) => base.replace(/\/+$/, "") + path;

/** Só HTTPS (ou HTTP para a própria máquina): a chave nunca vai em texto puro pela rede. */
export function assertSafeBaseUrl(baseUrl: string): void {
	let u: URL;
	try {
		u = new URL(baseUrl);
	} catch {
		throw new ProviderError(`Endereço inválido: "${baseUrl}".`, "config");
	}
	const local = ["localhost", "127.0.0.1", "[::1]", "::1"].includes(u.hostname);
	if (u.protocol !== "https:" && !(u.protocol === "http:" && local)) {
		throw new ProviderError("O endereço do provedor precisa usar HTTPS (HTTP só é aceito para localhost).", "config");
	}
}

function headersFor(t: ProviderTarget, withJsonBody = true): Record<string, string> {
	const h: Record<string, string> = { "user-agent": "codelens-ai" };
	if (withJsonBody) h["content-type"] = "application/json";
	if (t.protocol === "anthropic") {
		h["anthropic-version"] = ANTHROPIC_VERSION;
		if (t.apiKey) h["x-api-key"] = t.apiKey;
	} else if (t.apiKey) {
		h.authorization = `Bearer ${t.apiKey}`;
	}
	return h;
}

export function buildRequest(call: ProviderCall, prompt: string) {
	if (call.protocol === "anthropic") {
		return {
			url: joinUrl(call.baseUrl, "/v1/messages"),
			headers: headersFor(call),
			body: JSON.stringify({
				model: call.model,
				max_tokens: call.maxTokens,
				messages: [{ role: "user", content: prompt }],
			}),
		};
	}
	// OpenAI-compatível: não envia limite de tokens (nomes do parâmetro variam entre provedores).
	const payload: Record<string, unknown> = {
		model: call.model,
		messages: [{ role: "user", content: prompt }],
	};
	const effort = call.reasoningEffort ?? (supportsReasoningEffort(call.model) ? "low" : undefined);
	if (effort) payload.reasoning_effort = effort;
	return {
		url: joinUrl(call.baseUrl, "/chat/completions"),
		headers: headersFor(call),
		body: JSON.stringify(payload),
	};
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Extrai um identificador de erro (`code`) de um objeto de erro desconhecido.
 *
 * Esta função verifica se o argumento é um objeto e busca por uma propriedade
 * `code` do tipo string. Ela prioriza a busca na propriedade `cause` (se esta
 * for um objeto contendo um `code`), o que é comum em erros com causa subjacente.
 * Se nenhum `code` for encontrado, retorna uma string vazia.
 *
 * @param {unknown} err - Um valor desconhecido supostamente representando um erro.
 * @returns {string}	O código do erro se encontrado e do tipo string; caso contrário, uma string vazia.
 *
 * @example
 * ```ts
 * const myErr = new Error("Falha");
 * (myErr as any).code = "DB_TIMEOUT";
 *
 * const code = getErrorCode(myErr);
 * console.log(code); // "DB_TIMEOUT"
 *
 * const errWithCause = new Error("Erro externo");
 * (errWithCause as any).cause = { code: "NET_ERROR" };
 *
 * const causeCode = getErrorCode(errWithCause);
 * console.log(causeCode); // "NET_ERROR"
 * ```
 */
function getErrorCode(err: unknown): string {
	if (!isRecord(err)) return "";
	if (isRecord(err.cause) && typeof err.cause.code === "string") return err.cause.code;
	return typeof err.code === "string" ? err.code : "";
}

export function parseResponse(protocol: Protocol, data: unknown): { text: string; truncated: boolean } {
	const root = isRecord(data) ? data : {};
	if (protocol === "anthropic") {
		const blocks = Array.isArray(root.content) ? root.content : [];
		const text = blocks
			.filter((b): b is Record<string, unknown> => isRecord(b) && b.type === "text")
			.map((b) => (typeof b.text === "string" ? b.text : ""))
			.join("");
		return { text, truncated: root.stop_reason === "max_tokens" };
	}
	const choices = Array.isArray(root.choices) ? root.choices : [];
	const choice = isRecord(choices[0]) ? choices[0] : {};
	const message = isRecord(choice.message) ? choice.message : {};
	const c = message.content;
	const text = typeof c === "string" ? c : Array.isArray(c) ? c.map((p) => (isRecord(p) && typeof p.text === "string" ? p.text : "")).join("") : "";
	return { text, truncated: choice.finish_reason === "length" };
}

function extractMessage(body: string): string {
	try {
		const j = JSON.parse(body);
		const e = Array.isArray(j) ? (j[0]?.error ?? j[0]) : (j?.error ?? j);
		const m = typeof e === "string" ? e : e?.message;
		return typeof m === "string" ? m : body.slice(0, 300).trim();
	} catch {
		return body.slice(0, 300).trim();
	}
}

export function mapHttpError(status: number, body: string): ProviderError {
	const detail = extractMessage(body);
	const tail = detail ? ` (${detail})` : "";
	if (status === 401 || status === 403) return new ProviderError(`Chave de API inválida ou sem permissão${tail}.`, "auth", status);
	if (status === 402) return new ProviderError(`Saldo ou créditos insuficientes${tail}.`, "quota", status);
	if (status === 429) return new ProviderError(`Limite de uso ou de taxa atingido${tail}.`, "quota", status);
	if (status === 404 || (status === 400 && /model/i.test(detail))) return new ProviderError(`Modelo não encontrado ou indisponível${tail}.`, "model", status);
	return new ProviderError(`Erro HTTP ${status}${tail}.`, "http", status);
}

async function request(url: string, init: { method: string; headers: Record<string, string>; body?: string }, baseUrl: string, opts: RequestOptions): Promise<string> {
	const doFetch = opts.fetchImpl ?? defaultFetch;
	const ctrl = new AbortController();
	let timedOut = false;
	const timer = setTimeout(() => {
		timedOut = true;
		ctrl.abort();
	}, opts.timeoutMs ?? 120000);
	const onAbort = () => ctrl.abort();
	if (opts.signal) {
		if (opts.signal.aborted) ctrl.abort();
		else opts.signal.addEventListener("abort", onAbort);
	}
	try {
		const res = await doFetch(url, { ...init, signal: ctrl.signal });
		const text = await res.text();
		if (!res.ok) throw mapHttpError(res.status, text);
		return text;
	} catch (e) {
		if (e instanceof ProviderError) throw e;
		if (timedOut) throw new ProviderError("Tempo limite excedido sem resposta do provedor.", "timeout");
		if (opts.signal?.aborted) throw new ProviderError("Cancelado.", "cancelled");
		const host = (() => {
			try {
				return new URL(baseUrl).host;
			} catch {
				return baseUrl;
			}
		})();
		const cause = getErrorCode(e);
		const hint = cause === "ECONNREFUSED" ? " O serviço está em execução (ex.: Ollama)?" : "";
		throw new ProviderError(`Não consegui conectar a ${host}.${hint}`, "network");
	} finally {
		clearTimeout(timer);
		opts.signal?.removeEventListener("abort", onAbort);
	}
}

export async function generate(call: ProviderCall, prompt: string, opts: RequestOptions = {}): Promise<string> {
	assertSafeBaseUrl(call.baseUrl);
	if (!call.model.trim()) throw new ProviderError("Nenhum modelo definido para este provedor.", "model");
	const req = buildRequest(call, prompt);
	const raw = await request(req.url, { method: "POST", headers: req.headers, body: req.body }, call.baseUrl, opts);
	let data: unknown;
	try {
		data = JSON.parse(raw);
	} catch {
		throw new ProviderError("Resposta do provedor não é um JSON válido.", "http");
	}
	const { text, truncated } = parseResponse(call.protocol, data);
	if (truncated)
		throw new ProviderError(
			'A resposta foi cortada pelo limite de tokens, então nada foi aplicado. Aumente "codelensAi.maxTokens" (ou use um modelo com saída maior).',
			"truncated"
		);
	if (!text.trim()) throw new ProviderError("O modelo devolveu uma resposta vazia.", "http");
	return text;
}

export async function listModels(target: ProviderTarget, opts: RequestOptions = {}): Promise<string[]> {
	assertSafeBaseUrl(target.baseUrl);
	const url = target.protocol === "anthropic" ? joinUrl(target.baseUrl, "/v1/models?limit=100") : joinUrl(target.baseUrl, "/models");
	const raw = await request(url, { method: "GET", headers: headersFor(target, false) }, target.baseUrl, opts);
	let data: unknown;
	try {
		data = JSON.parse(raw);
	} catch {
		throw new ProviderError("A lista de modelos não é um JSON válido.", "http");
	}
	const root = isRecord(data) ? data : {};
	const items: unknown[] = Array.isArray(data) ? data : Array.isArray(root.data) ? root.data : Array.isArray(root.models) ? root.models : [];
	const ids = items
		.map((m) => (typeof m === "string" ? m : isRecord(m) ? (m.id ?? m.name) : undefined))
		.filter((x): x is string => typeof x === "string" && x.length > 0)
		.map((x) => x.replace(/^models\//, ""));
	return [...new Set(ids)].sort((a, b) => a.localeCompare(b));
}

/** Falhas que valem uma nova tentativa (rede, tempo limite, 5xx, 429 passageiro de taxa). Cota diária, chave, modelo e saldo não. */
export function isTransientError(err: unknown): boolean {
	if (err instanceof ProviderError) {
		if (err.code === "network" || err.code === "timeout") return true;
		if (err.code === "http") return err.status === undefined || err.status >= 500;
		if (err.code === "quota") {
			// HTTP 429 de cota diária / plano / billing não se resolve em poucos segundos.
			if (err.status !== 429) return false;
			return !/per day|daily|free_tier|quota exceeded|check your plan|billing/i.test(err.message);
		}

		return false;
	}

	const msg = err instanceof Error ? err.message : String(err);

	if (/credit|quota|limit|permission|blocked|auth/i.test(msg)) return false;
	return /ECONN|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|fetch failed|socket hang up|network|timed? ?out|\b5\d\d\b/i.test(msg);
}

/** Falhas que justificam alternar automaticamente para outro provedor/modelo de fallback. */
export function isFallbackEligibleError(err: unknown): boolean {
	if (err instanceof ProviderError) {
		if (err.code === "quota" || err.code === "timeout" || err.code === "network") return true;
		if (err.code === "http") return err.status === undefined || err.status >= 500;
		return false;
	}
	return isTransientError(err);
}
