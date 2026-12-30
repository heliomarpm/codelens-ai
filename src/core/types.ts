import type * as vscode from "vscode";
import type { ActionType, ApiKind, Via } from "../utils/prompt";
import type * as providers from "../utils/providers";

export type { ActionType, ApiKind, Via };

export interface LensAction {
	id: string;
	title: string;
	prompt: string;
	type?: ActionType;
	via?: Via;
	provider?: string;
	model?: string;
	apiType?: ApiKind;
	apiPrompt?: string;
	more?: boolean;
	hideInTests?: boolean;
	enabled?: boolean;
}

export interface Job {
	uri: vscode.Uri;
	sigLine: number;
	endLine: number;
	name: string;
	action: LensAction;
	input?: string;
	at: number;
}

export interface Prepared {
	job: Job;
	doc: vscode.TextDocument;
	lines: string[];
	top: number;
	version: number;
	basePrompt: string;
	type: ApiKind;
	source?: string;
	existingTestUri?: vscode.Uri;
	testFramework?: string;
	targetTestRel?: string;
}

export type Outcome = "applied" | "discarded" | "stale" | "opened";

export type ProviderChoice = "copilot" | providers.ApiProviderId;

export interface ProviderSettings {
	model?: string;
	baseUrl?: string;
	protocol?: string;
}

export interface ApiTarget {
	protocol: providers.Protocol;
	baseUrl: string;
	model: string;
	needsKey: boolean;
	label: string;
}
