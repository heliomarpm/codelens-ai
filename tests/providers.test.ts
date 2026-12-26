import * as assert from "node:assert/strict";
import { describe, it } from "vitest";
import { assertSafeBaseUrl, buildRequest, type FetchLike, generate, listModels, mapHttpError, PRESETS, ProviderError, parseResponse } from "../src/utils/providers";

const call = (over: object = {}) => ({ protocol: "openai" as const, baseUrl: "https://api.example.com/v1/", apiKey: "k", model: "m", maxTokens: 100, ...over });
const reply =
	(status: number, body: unknown): FetchLike =>
	async () => ({
		ok: status >= 200 && status < 300,
		status,
		text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
	});

async function rejects(p: Promise<unknown>, code: string) {
	await assert.rejects(p, (e: unknown) => e instanceof ProviderError && e.code === code);
}

describe("providers", () => {
	it("valida presets, buildRequest, parseResponse, segurança e erros HTTP", () => {
		assert.equal(PRESETS.gemini.baseUrl, "https://generativelanguage.googleapis.com/v1beta/openai/");
		assert.equal(PRESETS.deepseek.baseUrl, "https://api.deepseek.com");
		assert.equal(PRESETS.ollama.needsKey, false);

		// buildRequest
		const a = buildRequest(call({ protocol: "anthropic", baseUrl: "https://api.anthropic.com" }), "oi");
		assert.equal(a.url, "https://api.anthropic.com/v1/messages");
		assert.equal(a.headers["x-api-key"], "k");
		assert.equal(a.headers["anthropic-version"], "2023-06-01");
		assert.deepEqual(JSON.parse(a.body), { model: "m", max_tokens: 100, messages: [{ role: "user", content: "oi" }] });
		const o = buildRequest(call(), "oi");
		assert.equal(o.url, "https://api.example.com/v1/chat/completions");
		assert.equal(o.headers["authorization"], "Bearer k");
		assert.equal("max_tokens" in JSON.parse(o.body), false);
		assert.equal("authorization" in buildRequest(call({ apiKey: undefined }), "x").headers, false);

		// parseResponse
		assert.deepEqual(parseResponse("anthropic", { content: [{ type: "text", text: "a" }, { type: "thinking" }, { type: "text", text: "b" }], stop_reason: "end_turn" }), {
			text: "ab",
			truncated: false,
		});
		assert.equal(parseResponse("anthropic", { content: [], stop_reason: "max_tokens" }).truncated, true);
		assert.deepEqual(parseResponse("openai", { choices: [{ message: { content: "x" }, finish_reason: "stop" }] }), { text: "x", truncated: false });
		assert.equal(parseResponse("openai", { choices: [{ message: { content: "x" }, finish_reason: "length" }] }).truncated, true);

		// segurança do endereço
		assertSafeBaseUrl("https://api.deepseek.com");
		assertSafeBaseUrl("http://localhost:11434/v1");
		assert.throws(() => assertSafeBaseUrl("http://evil.example.com"), ProviderError);
		assert.throws(() => assertSafeBaseUrl("nao-e-url"), ProviderError);

		// erros HTTP
		assert.equal(mapHttpError(401, '{"error":{"message":"bad key"}}').code, "auth");
		assert.match(mapHttpError(401, '{"error":{"message":"bad key"}}').message, /bad key/);
		assert.equal(mapHttpError(429, '[{"error":{"message":"slow down"}}]').code, "quota");
		assert.equal(mapHttpError(402, "Insufficient Balance").code, "quota");
		assert.equal(mapHttpError(404, "{}").code, "model");
		assert.equal(mapHttpError(400, '{"error":{"message":"unknown model x"}}').code, "model");
		assert.equal(mapHttpError(500, "boom").code, "http");
	});

	it("generate trata sucesso, erro, timeout, cancelamento e listModels", async () => {
		assert.equal(await generate(call(), "p", { fetchImpl: reply(200, { choices: [{ message: { content: "ok" }, finish_reason: "stop" }] }) }), "ok");
		await rejects(generate(call(), "p", { fetchImpl: reply(200, { choices: [{ message: { content: "  " }, finish_reason: "stop" }] }) }), "http");
		await rejects(generate(call(), "p", { fetchImpl: reply(200, { choices: [{ message: { content: "meio" }, finish_reason: "length" }] }) }), "truncated");
		await rejects(generate(call(), "p", { fetchImpl: reply(401, "{}") }), "auth");
		await rejects(generate(call(), "p", { fetchImpl: reply(200, "não é json") }), "http");
		await rejects(generate(call({ model: " " }), "p", { fetchImpl: reply(200, {}) }), "model");
		await rejects(generate(call({ baseUrl: "http://evil.example.com" }), "p", { fetchImpl: reply(200, {}) }), "config");
		await rejects(
			generate(call(), "p", {
				fetchImpl: async () => {
					const e: any = new Error("fetch failed");
					e.cause = { code: "ECONNREFUSED" };
					throw e;
				},
			}),
			"network"
		);

		// timeout e cancelamento respeitam o sinal
		const hang: FetchLike = (_u, init) => new Promise((_res, rej) => init.signal!.addEventListener("abort", () => rej(new Error("aborted"))));
		await rejects(generate(call(), "p", { fetchImpl: hang, timeoutMs: 30 }), "timeout");
		const ctrl = new AbortController();
		setTimeout(() => ctrl.abort(), 20);
		await rejects(generate(call(), "p", { fetchImpl: hang, signal: ctrl.signal, timeoutMs: 5000 }), "cancelled");

		// listModels
		const ids = await listModels(
			{ protocol: "openai", baseUrl: "https://api.example.com/v1", apiKey: "k" },
			{ fetchImpl: reply(200, { data: [{ id: "models/gemini-b" }, { id: "gemini-a" }, { id: "gemini-a" }] }) }
		);
		assert.deepEqual(ids, ["gemini-a", "gemini-b"]);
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
		assert.equal(seen, "https://api.anthropic.com/v1/models?limit=100");
		await rejects(listModels({ protocol: "openai", baseUrl: "https://api.example.com/v1" }, { fetchImpl: reply(403, "{}") }), "auth");
	});
});
