export type Summary = {
	title?: string;
	id: string;
	occurred_at: string;
	latest_report_id: string | null;
};
export type Observation = {
	id: string;
	at: string;
	service: string;
	kind: "event" | "metric" | "ticket" | "log";
	text: string;
	name?: string;
	value?: number;
	unit?: string;
};
export type Incident = {
	id: string;
	occurred_at: string;
	service_candidates: string[];
	observations: Observation[];
};
export type Source = {
	id: string;
	kind: "observation" | "runbook";
	reference: string;
	revision: string | null;
	excerpt: string;
};
export type Claim = { text: string; citations: string[] };
export type Report = {
	inspection?: {
		mode: "guard" | "fake" | "ollama";
		payload: { prompt: string; options: Record<string, number> } | null;
		output: unknown;
	} | null;
	model?: string | null;
	id: string;
	incident_id: string;
	created_at: string;
	severity: "critical" | "high" | "medium" | "low" | "unknown";
	affected_service: string;
	classification_sources: string[];
	status: "answered" | "abstained";
	diagnosis: Claim | null;
	recommendation: Claim | null;
	reason: string | null;
	sources: Source[];
	reviewed: boolean;
};
export type Detail = { incident: Incident; reports: Report[] };
export type Template = {
	scenario: string;
	variant: number;
	event: string;
	metric: string;
	unit: string;
	value: number;
	log: string;
	ticket: string;
};
export type Profile = {
	id: string;
	label: string;
	tag: string;
	family: string;
	size: string;
	quantization: string;
	download?: string | null;
	placement?: string | null;
	think?: false | "low";
	source: string;
	license: string;
	experimental: boolean;
	registered?: boolean;
	policy?: string;
	status: "installed" | "missing" | "unknown" | "fake" | "changed";
	digest: string | null;
	runtime: string;
};
export type Catalog = {
	models: Profile[];
	default_model: string;
	max_trials: number;
	templates?: Template[];
	case_suites: {
		id: string;
		label: string;
		imported?: boolean;
		instruction?: string;
		version?: string;
		cases: {
			id: string;
			scenario: string;
			seed: number;
			split?: string;
			title?: string;
			input?: string;
		}[];
	}[];
	suites?: Record<"dev" | "heldout", { scenario: string; seed: number }[]>;
	scenarios: string[];
	model: string;
};
export type Result = {
	model: string;
	split: "dev" | "heldout";
	rag: boolean;
	cases: number;
	accuracy: number;
	errors: number;
	coverage: number;
	seconds: number;
};
export class ApiError extends Error {
	constructor(
		message: string,
		readonly incident?: string,
	) {
		super(message);
	}
}

export async function api<T>(
	path: string,
	method = "GET",
	body?: unknown,
): Promise<T> {
	const response = await fetch(`/api/v1${path}`, {
		method,
		headers: body === undefined ? {} : { "Content-Type": "application/json" },
		// Preserve uploaded bytes for strict UTF-8 and duplicate-key validation.
		body: body instanceof File ? body : JSON.stringify(body),
	});
	if (!response.ok) {
		const fault = await response.json().catch(() => null);
		throw new ApiError(
			response.status === 409 && method === "POST" && path === "/incidents"
				? "That incident already exists. Choose another seed or open the saved incident."
				: response.status === 422 && path === "/incidents"
					? "Use a valid scenario and seed or an unmodified synthetic incident."
					: fault?.message ||
						(typeof fault?.detail === "string" && fault.detail) ||
						"Request failed. Check the local services and try again.",
			fault?.incident_id,
		);
	}
	return response.json();
}

export async function readIncident(file: File) {
	if (!/\.json$/i.test(file.name))
		throw new ApiError(
			"Choose a synthetic incident file with a .json extension.",
		);
	if (file.size > 60 * 1024)
		throw new ApiError("Choose a smaller incident file, up to 60 KiB.");
	const text = await file.text().catch(() => {
		throw new ApiError(
			"Could not read the file. Choose an accessible local file.",
		);
	});
	let record: Partial<Incident> | null;
	try {
		record = JSON.parse(text);
	} catch {
		throw new ApiError(
			"This file is not valid JSON. Check the syntax or use an exported synthetic incident.",
		);
	}
	if (
		!record?.id ||
		!Array.isArray(record.observations) ||
		!Array.isArray(record.service_candidates)
	)
		throw new ApiError(
			"This JSON is missing incident fields. Choose an exported synthetic incident.",
		);
	return record as Incident;
}

export function timestamp(iso: string) {
	const d = new Date(iso);
	return d.toLocaleString("en-GB", {
		day: "2-digit",
		month: "short",
		hour: "2-digit",
		minute: "2-digit",
		timeZone: "UTC",
	});
}
