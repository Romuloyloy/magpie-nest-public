import type { Incident, Report, Profile } from "./api";
export function modelId(arm: string) {
	return arm === "control" ? "4b" : arm.replace(/-(plain|direct)$/, "");
}
export function diagnostic(arm: string) {
	return arm === "control" || arm.endsWith("-plain");
}
export function armLabel(arm: string, profiles: Profile[]) {
	const id = modelId(arm);
	const label = profiles.find((p) => p.id === id)?.label ?? id;
	if (arm.endsWith("-direct")) return label;
	return (
		label + (diagnostic(arm) ? " without runbooks (diagnostic)" : " + runbooks")
	);
}
export function usable(p?: Profile) {
	return p?.status === "installed" || p?.status === "fake";
}
export function copySetup(run: Entry, currentVersion?: string): Setup {
	const { suite, scenario, seed, arms, cases, suite_id } = run;
	const models = [...new Set(arms.map(modelId))];
	const retrieval = [...new Set(arms.map((a) => !diagnostic(a)))];
	return {
		suite_id,
		custom_input: run.custom_input ?? undefined,
		cases: cases?.map(({ id, seed }) => ({ id, seed })),
		suite,
		scenario,
		seed,
		prompt_version: currentVersion ?? run.prompt_version ?? "triage-v2",
		models,
		savedLabels: Object.fromEntries(
			(run.profiles ?? []).map((p) => [p.id, p.label]),
		),
		retrieval,
		legacy: arms.length === models.length * retrieval.length ? undefined : arms,
	};
}
export function request({
	models,
	retrieval,
	legacy,
	savedLabels: _labels,
	...rest
}: Setup) {
	if (rest.custom_input) rest.custom_input = trimCustom(rest.custom_input);
	if (rest.suite_id && rest.suite_id !== "it-triage")
		return { ...rest, models };
	return legacy ? { ...rest, arms: legacy } : { ...rest, models, retrieval };
}
export const suites = {
	custom: "Selected incidents",
	single: "One incident",
	dev: "Development · 3 cases",
	heldout: "Held out · 3 cases",
};
export type Arm = string;
export type PromptVersion = string;
export type Extraction = {
	note: string;
	expected?: {
		item: "clips" | "bolts" | "washers";
		quantity: number | null;
		urgent: boolean | null;
	};
};
export type Documents = {
	a: string;
	b: string;
	question: string;
	expected?:
		| { answer: string; citation: "A" | "B" }
		| { answer: null; citation: null };
};
export type CustomInput = Extraction | Documents;
export function trimCustom(input: CustomInput): CustomInput {
	if ("note" in input) return { ...input, note: input.note.trim() };
	const { a, b, question, expected } = input;
	return {
		a: a.trim(),
		b: b.trim(),
		question: question.trim(),
		expected:
			expected?.answer != null
				? { ...expected, answer: expected.answer.trim() }
				: expected,
	};
}
export type Setup = {
	custom_input?: CustomInput;
	prompt_version: PromptVersion;
	suite: keyof typeof suites;
	suite_id?: string;
	cases?: { id: string; seed: number }[];
	scenario: string;
	seed: number;
	models: string[];
	savedLabels?: Record<string, string>;
	retrieval: boolean[];
	legacy?: Arm[];
};
export type Gold = {
	scenario: string;
	seed: number;
	severity: string;
	service: string;
	cause: string;
	check: string;
	chunk_id: string;
	abstain: boolean;
};
export type Trial = {
	coverage?: {
		version: string;
		label: "supported" | "no_relevant" | "ambiguous" | "unlabelled";
	} & (
		| { state: "scored"; matched: string[]; missed: string[]; total: number }
		| {
				state:
					| "disabled"
					| "guard"
					| "missing"
					| "fake"
					| "unconfirmed"
					| "ungraded";
		  }
	);
	trace?: {
		sections?: string[];
		trimmed?: number;
		num_ctx?: number;
		num_predict?: number;
		prompt_eval_count?: number;
		eval_count?: number;
		done_reason?: "stop" | "length";
	};
	prompt_version?: PromptVersion;
	diagnostic?: {
		stage: string;
		code: string;
		rule: string;
		call: "none" | "attempted" | "sent" | "response";
		payload: object | null;
		preview: string | null;
		redacted: boolean;
		truncated: boolean;
	} | null;
	arm: Arm;
	incident: Incident | { id: string; title: string; input: string };
	expected: Gold | Record<string, unknown> | null;
	status: "pending" | "running" | "done" | "invalid" | "timeout" | "cancelled";
	model: string;
	elapsed_ms: number | null;
	report:
		| Report
		| {
				output: Record<string, unknown>;
				inspection: { mode: "fake" | "ollama"; payload: object | null };
		  }
		| null;
	grade: {
		verdict: "pass" | "fail" | "invalid" | "ungraded";
		reason: string;
	} | null;
};
export type Entry = Pick<
	Setup,
	"scenario" | "seed" | "suite" | "cases" | "suite_id" | "custom_input"
> & {
	imported_category?: {
		id: string;
		name: string;
		instruction: string;
		version: string;
		digest: string;
	};
	arms: Arm[];
	profiles?: Profile[];
	snapshot_version?: number;
	benchmark_version?: string;
	fixture_version?: string;
	scorer_version?: string;
	retrieval_version?: string | null;
	retrieval_top_k?: number | null;
	encoder?: string | null;
	prompt_version?: PromptVersion;
	id: string;
	title: string;
	created_at: string;
	finished_at: string | null;
	status: "running" | "stopping" | "completed" | "cancelled" | "failed";
	total: number;
	done: number;
	metrics: Record<
		Arm,
		Record<
			| "total"
			| "pass"
			| "fail"
			| "invalid"
			| "timeout"
			| "cancelled"
			| "ollama"
			| "guard"
			| "fake"
			| "abstain",
			number
		> & { ungraded?: number; eligible?: number }
	>;
};
export type Run = Entry & { trials: Trial[] };
export type Preview = {
	incident: Incident;
	library: {
		id: string;
		heading: string;
		revision: string;
		text: string;
		service: string;
	}[];
};
export const active = (row: Entry) =>
	row.status === "running" || row.status === "stopping";
export const runPath = (id: string) => `/runs/${encodeURIComponent(id)}`;

export function clearMissing(setup: Setup, unavailable: string[]): Setup {
	const keep = (id: string) => !unavailable.includes(id);
	const arms = setup.legacy?.filter((a) => keep(modelId(a)));
	return {
		...setup,
		models: setup.models.filter(keep),
		legacy: arms?.length ? arms : undefined,
		retrieval: arms?.length
			? [...new Set(arms.map((a) => !diagnostic(a)))]
			: setup.retrieval,
	};
}
