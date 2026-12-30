import { describe, expect, it } from "vitest";
import {
	assertSafeBaseUrl,
	buildRequest,
	type FetchLike,
	generate,
	isFallbackEligibleError,
	isTransientError,
	listModels,
	mapHttpError,
	PRESETS,
	ProviderError,
	parseResponse,
	supportsReasoningEffort,
} from "../src/utils/providers";

const call = (over: object = {}) => ({ protocol: "openai" as const, baseUrl: "https://api.example.com/v1/", apiKey: "k", model: "m", maxTokens: 100, ...over });
const reply =
	(status: number, body: unknown): FetchLike =>
	async () => ({
		ok: status >= 200 && status < 300,
		status,
		text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
	});

async function rejectsWithCode(p: Promise<unknown>, code: string) {
	await expect(p).rejects.toMatchObject({ name: "ProviderError", code });
}

describe("providers", () => {
	it("valida presets, buildRequest, parseResponse, segurança e erros HTTP", () => {
		expect(PRESETS.gemini.baseUrl).toBe("https://generativelanguage.googleapis.com/v1beta/openai/");
		expect(PRESETS.deepseek.baseUrl).toBe("https://api.deepseek.com");
		expect(PRESETS.ollama.needsKey).toBe(false);
		expect(PRESETS.groq.needsKey).toBe(true);
		expect(PRESETS.openrouter.needsKey).toBe(true);
		expect(PRESETS.cerebras.needsKey).toBe(true);
		expect(PRESETS.codestral.needsKey).toBe(true);
		expect(PRESETS.mistral.needsKey).toBe(true);
		for (const [id, preset] of Object.entries(PRESETS)) {
			if (id !== "custom") expect(() => assertSafeBaseUrl(preset.baseUrl)).not.toThrow();
		}

		// buildRequest
		const a = buildRequest(call({ protocol: "anthropic", baseUrl: "https://api.anthropic.com" }), "oi");
		expect(a.url).toBe("https://api.anthropic.com/v1/messages");
		expect(a.headers["x-api-key"]).toBe("k");
		expect(a.headers["anthropic-version"]).toBe("2023-06-01");
		expect(JSON.parse(a.body)).toEqual({ model: "m", max_tokens: 100, messages: [{ role: "user", content: "oi" }] });
		const o = buildRequest(call(), "oi");
		expect(o.url).toBe("https://api.example.com/v1/chat/completions");
		expect(o.headers.authorization).toBe("Bearer k");
		expect("max_tokens" in JSON.parse(o.body)).toBe(false);
		expect("reasoning_effort" in JSON.parse(o.body)).toBe(false);
		expect("authorization" in buildRequest(call({ apiKey: undefined }), "x").headers).toBe(false);

		// reasoning_effort: envia "low" automaticamente em modelos de raciocínio compatíveis
		expect(supportsReasoningEffort("o3-mini")).toBe(true);
		expect(supportsReasoningEffort("openai/o4-mini")).toBe(true);
		expect(supportsReasoningEffort("gpt-5")).toBe(true);
		expect(supportsReasoningEffort("deepseek-reasoner")).toBe(true);
		expect(supportsReasoningEffort("deepseek/deepseek-r1")).toBe(true);
		expect(supportsReasoningEffort("gpt-4o-mini")).toBe(false);
		expect(JSON.parse(buildRequest(call({ model: "o3-mini" }), "oi").body).reasoning_effort).toBe("low");
		expect(JSON.parse(buildRequest(call({ model: "gpt-4o", reasoningEffort: "medium" }), "oi").body).reasoning_effort).toBe("medium");

		// parseResponse
		expect(parseResponse("anthropic", { content: [{ type: "text", text: "a" }, { type: "thinking" }, { type: "text", text: "b" }], stop_reason: "end_turn" })).toEqual({
			text: "ab",
			truncated: false,
		});
		expect(parseResponse("anthropic", { content: [], stop_reason: "max_tokens" }).truncated).toBe(true);
		expect(parseResponse("openai", { choices: [{ message: { content: "x" }, finish_reason: "stop" }] })).toEqual({ text: "x", truncated: false });
		expect(parseResponse("openai", { choices: [{ message: { content: "x" }, finish_reason: "length" }] }).truncated).toBe(true);

		// segurança do endereço
		assertSafeBaseUrl("https://api.deepseek.com");
		assertSafeBaseUrl("http://localhost:11434/v1");
		expect(() => assertSafeBaseUrl("http://evil.example.com")).toThrow(ProviderError);
		expect(() => assertSafeBaseUrl("nao-e-url")).toThrow(ProviderError);

		// erros HTTP
		expect(mapHttpError(401, '{"error":{"message":"bad key"}}').code).toBe("auth");
		expect(mapHttpError(401, '{"error":{"message":"bad key"}}').message).toMatch(/bad key/);
		expect(mapHttpError(429, '[{"error":{"message":"slow down"}}]').code).toBe("quota");
		expect(mapHttpError(402, "Insufficient Balance").code).toBe("quota");
		expect(mapHttpError(404, "{}").code).toBe("model");
		expect(mapHttpError(400, '{"error":{"message":"unknown model x"}}').code).toBe("model");
		expect(mapHttpError(500, "boom").code).toBe("http");
	});

	it("generate trata sucesso, erro, timeout, cancelamento e listModels", async () => {
		expect(await generate(call(), "p", { fetchImpl: reply(200, { choices: [{ message: { content: "ok" }, finish_reason: "stop" }] }) })).toBe("ok");
		await rejectsWithCode(generate(call(), "p", { fetchImpl: reply(200, { choices: [{ message: { content: "  " }, finish_reason: "stop" }] }) }), "http");
		await rejectsWithCode(generate(call(), "p", { fetchImpl: reply(200, { choices: [{ message: { content: "meio" }, finish_reason: "length" }] }) }), "truncated");
		await rejectsWithCode(generate(call(), "p", { fetchImpl: reply(401, "{}") }), "auth");
		await rejectsWithCode(generate(call(), "p", { fetchImpl: reply(200, "não é json") }), "http");
		await rejectsWithCode(generate(call({ model: " " }), "p", { fetchImpl: reply(200, {}) }), "model");
		await rejectsWithCode(generate(call({ baseUrl: "http://evil.example.com" }), "p", { fetchImpl: reply(200, {}) }), "config");
		await rejectsWithCode(
			generate(call(), "p", {
				fetchImpl: async () => {
					const err = new Error("fetch failed") as Error & { cause?: { code: string } };
					err.cause = { code: "ECONNREFUSED" };
					throw err;
				},
			}),
			"network"
		);
		await rejectsWithCode(
			generate(call(), "p", {
				fetchImpl: async () => {
					const err = new Error("reset") as Error & { code?: string };
					err.code = "ECONNRESET";
					throw err;
				},
			}),
			"network"
		);
		await rejectsWithCode(
			generate(call(), "p", {
				fetchImpl: async () => {
					throw "raw error";
				},
			}),
			"network"
		);

		// timeout e cancelamento respeitam o sinal
		const hang: FetchLike = (_u, init) => new Promise((_res, rej) => init.signal?.addEventListener("abort", () => rej(new Error("aborted"))));
		await rejectsWithCode(generate(call(), "p", { fetchImpl: hang, timeoutMs: 30 }), "timeout");
		const ctrl = new AbortController();
		setTimeout(() => ctrl.abort(), 20);
		await rejectsWithCode(generate(call(), "p", { fetchImpl: hang, signal: ctrl.signal, timeoutMs: 5000 }), "cancelled");

		// listModels
		const ids = await listModels(
			{ protocol: "openai", baseUrl: "https://api.example.com/v1", apiKey: "k" },
			{ fetchImpl: reply(200, { data: [{ id: "models/gemini-b" }, { id: "gemini-a" }, { id: "gemini-a" }] }) }
		);
		expect(ids).toEqual(["gemini-a", "gemini-b"]);
		let seen = "";
		await listModels(
			{ protocol: "anthropic", baseUrl: "https://api.anthropic.com", apiKey: "k" },
			{
				fetchImpl: async (u) => {
					seen = u;
					return { ok: true, status: 200, text: async () => '{"data":[]}' };
				},
			}
		);
		expect(seen).toBe("https://api.anthropic.com/v1/models?limit=100");
		await rejectsWithCode(listModels({ protocol: "openai", baseUrl: "https://api.example.com/v1" }, { fetchImpl: reply(403, "{}") }), "auth");
		await rejectsWithCode(listModels({ protocol: "openai", baseUrl: "https://api.example.com/v1" }, { fetchImpl: reply(200, "nope") }), "http");
		expect(
			await listModels({ protocol: "openai", baseUrl: "http://localhost:11434/v1" }, { fetchImpl: reply(200, { models: ["llama3", { name: "qwen" }, { id: "" }, 42] }) })
		).toEqual(["llama3", "qwen"]);
		expect(await listModels({ protocol: "openai", baseUrl: "https://api.example.com/v1" }, { fetchImpl: reply(200, [{ id: "m-arr-2" }, { id: "m-arr-1" }]) })).toEqual([
			"m-arr-1",
			"m-arr-2",
		]);

		// parseResponse com content em array e isTransientError
		expect(parseResponse("openai", { choices: [{ message: { content: [{ text: "p1" }, { text: "p2" }] }, finish_reason: "stop" }] }).text).toBe("p1p2");
		expect(parseResponse("openai", { choices: [{ message: { content: 123 } }] }).text).toBe("");
		expect(isTransientError(new ProviderError("net", "network"))).toBe(true);
		expect(isTransientError(new ProviderError("to", "timeout"))).toBe(true);
		expect(isTransientError(new ProviderError("500", "http", 500))).toBe(true);
		expect(isTransientError(new ProviderError("400", "http", 400))).toBe(false);
		expect(isTransientError(new ProviderError("429", "quota", 429))).toBe(true);
		expect(isTransientError(new ProviderError("Quota exceeded for metric free_tier_requests per day", "quota", 429))).toBe(false);
		expect(isTransientError(new ProviderError("402", "quota", 402))).toBe(false);
		expect(isTransientError(new ProviderError("auth", "auth", 401))).toBe(false);
		expect(isTransientError(new Error("ECONNRESET"))).toBe(true);
		expect(isTransientError(new Error("quota exceeded"))).toBe(false);
		expect(isTransientError("network error")).toBe(true);

		expect(isFallbackEligibleError(new ProviderError("quota", "quota", 429))).toBe(true);
		expect(isFallbackEligibleError(new ProviderError("billing", "quota", 402))).toBe(true);
		expect(isFallbackEligibleError(new ProviderError("timeout", "timeout"))).toBe(true);
		expect(isFallbackEligibleError(new ProviderError("503", "http", 503))).toBe(true);
		expect(isFallbackEligibleError(new ProviderError("cancel", "cancelled"))).toBe(false);
		expect(isFallbackEligibleError(new ProviderError("auth", "auth", 401))).toBe(false);
	});
});
