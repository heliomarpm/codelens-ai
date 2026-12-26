// Helpers puros de prompt e classificação de ações (sem dependência do VS Code).

export type ActionType = "replace" | "doc" | "newFile" | "chat";
export type Via = "chat" | "direct";
export type ApiKind = "replace" | "doc" | "newFile" | "explain";

export interface PromptVariables {
	code: string;
	language: string;
	file: string;
	name: string;
	input?: string;
}

const WHAT: Record<Exclude<ActionType, "chat">, string> = {
	replace: "o trecho completo reescrito (mesma linguagem)",
	doc: "apenas o comentário de documentação, sem a assinatura nem o corpo do método",
	newFile: "o arquivo de testes completo",
};

export const splitLines = (text: string): string[] => text.split(/\r?\n/);

export function renderPromptTemplate(template: string, vars: PromptVariables): string {
	const table: Record<string, string> = {
		code: vars.code,
		language: vars.language,
		file: vars.file,
		name: vars.name,
		input: vars.input ?? "",
	};
	return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => table[key] ?? "");
}

export function formatHint(type: Exclude<ActionType, "chat">, withExplanation: boolean): string {
	return withExplanation
		? `FORMATO DA RESPOSTA: um único bloco de código contendo ${WHAT[type]}, seguido de uma explicação curta em português (até 6 tópicos) do que mudou e por quê. Nada antes do bloco de código.`
		: `FORMATO DA RESPOSTA: responda SOMENTE com um único bloco de código contendo ${WHAT[type]}, sem texto antes ou depois do bloco.`;
}

export function resolveActionVia(action: { via?: Via; type?: ActionType }): Via {
	if (action.via) return action.via;
	return action.type === "doc" || action.type === "newFile" ? "direct" : "chat";
}

export const isQuotaError = (msg: string): boolean => /credit|quota|limit/i.test(msg);
