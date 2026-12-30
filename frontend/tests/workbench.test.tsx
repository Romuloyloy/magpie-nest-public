import { clearMissing, type Setup } from "../src/experiment";
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { App } from "../src/App";
import { Manage } from "../src/Records";

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});
const catalog = {
	default_model: "8b",
	max_trials: 12,
	case_suites: [
		{
			id: "it-triage",
			label: "IT incident triage",
			cases: [0, 1, 2, 3, 4].map((seed) => ({
				id: "checkout-" + seed,
				scenario: "checkout",
				seed,
				split: "dev",
			})),
		},
		{
			id: "grounded",
			label: "Grounded document Q&A",
			version: "grounded-v1",
			cases: [
				{
					id: "returns",
					scenario: "grounded",
					seed: 0,
					title: "Returns",
					input: "Sealed kits",
				},
			],
		},
	],
	models: ["4b", "8b", "candidate", "absent", "offline"].map((id) => ({
		id,
		label: `Local ${id}`,
		status: id === "absent" ? "missing" : id === "offline" ? "unknown" : "fake",
	})),
	model: "fake",
	scenarios: ["checkout"],
	templates: [
		{ scenario: "checkout", variant: 0, ticket: "No orders" },
		{ scenario: "checkout", variant: 1, ticket: "Late receipts" },
	],
	suites: { dev: [0, 1, 2].map((seed) => ({ scenario: "checkout", seed })) },
};
const incident = {
	id: "case",
	occurred_at: "2025-01-01T00:00:00Z",
	service_candidates: ["checkout"],
	observations: [
		{
			id: "E",
			at: "2025-01-01T00:00:00Z",
			service: "checkout",
			kind: "event" as const,
			text: "Sale starts",
		},
	],
};
const expected = {
	scenario: "checkout",
	seed: 0,
	check: "Inspect",
	chunk_id: "R01",
	service: "checkout",
	severity: "critical",
	cause: "Pool exhausted",
	abstain: false,
};
const report = {
	inspection: { mode: "fake" },
	severity: "high",
	affected_service: "checkout",
	status: "answered",
	classification_sources: ["E"],
	sources: [
		{ kind: "observation", reference: "E", id: "E", excerpt: "Sale starts" },
	],
};
const run = {
	id: "sample",
	title: "",
	suite: "single",
	scenario: "checkout",
	seed: 1,
	created_at: "2026-01-01T00:00:00Z",
	status: "completed",
	done: 2,
	total: 2,
	metrics: {},
	arms: ["4b", "8b"],
	trials: ["4b", "8b"].map((arm) => ({
		arm,
		model: "fake",
		incident,
		expected,
		report,
		status: "done",
		elapsed_ms: 1,
		grade: { verdict: "fail", reason: "Wrong severity" },
	})),
};

function mount(running = false, version?: string, saved?: typeof run) {
	let started = running || !!saved;
	const fetch = vi.fn(async (url: string, init: RequestInit) => {
		if (url.endsWith("/catalog")) return Response.json(catalog);
		if (url.includes("/preview?"))
			return Response.json({
				incident,
				library: [
					{
						id: "R1",
						heading: "Pool guide",
						revision: "r1",
						text: "Count connections",
					},
				],
			});
		const row = {
			...(saved ?? run),
			status: running ? "running" : run.status,
			prompt_version: version,
			trials: (saved ?? run).trials.map((t) => ({
				...t,
				prompt_version: version,
			})),
		};
		if (init.method === "DELETE") {
			started = false;
			return Response.json({ deleted: true });
		}
		if (init.method === "POST") {
			started = true;
			return Response.json(row);
		}
		return Response.json(
			url.endsWith("/runs") ? { items: started ? [row] : [] } : row,
		);
	});
	vi.stubGlobal("fetch", fetch);
	render(<App />);
	return fetch;
}
const click = (name: RegExp) =>
	fireEvent.click(screen.getByRole("button", { name }));
it("previews evidence, posts only matched settings and separates grading from model output", async () => {
	const fetch = mount();
	await screen.findByText("Count connections");
	fireEvent.change(screen.getByLabelText("Incident 1"), {
		target: { value: "checkout-1" },
	});
	fireEvent.click(screen.getByLabelText("Local 4b"));
	await screen.findByText("Sale starts");
	click(/Start run/);
	await screen.findByText(/Pool exhausted/);
	expect(screen.getAllByText("Wrong severity")).toHaveLength(2);
	expect(screen.getAllByText("Prompt setting unknown")).toHaveLength(2);
	expect(screen.getByText(/Snapshot version unknown/)).toBeTruthy();
	expect(screen.getAllByText("fail")).toHaveLength(2);
	const sent = fetch.mock.calls.filter(([, init]) => init.method === "POST");
	expect(sent).toHaveLength(1);
	expect(JSON.parse(String(sent[0][1].body))).toEqual({
		scenario: "checkout",
		seed: 1,
		suite: "custom",
		suite_id: "it-triage",
		cases: [{ id: "checkout-1", seed: 1 }],
		models: ["4b", "8b"],
		retrieval: [true],
		prompt_version: "triage-v2",
	});
	const picker = screen.getByLabelText<HTMLSelectElement>("Prompt version");
	fireEvent.change(picker, { target: { value: "triage-v3" } });
	click(/Copy setup/);
	expect(document.activeElement).toBe(
		screen.getByRole("heading", { name: /Pick the evidence/ }),
	);
	expect(screen.getByText(/swipe sideways/i)).toBeTruthy();
	expect(picker.value).toBe("triage-v2");
	expect(
		fetch.mock.calls.filter(([, init]) => init.method === "POST"),
	).toHaveLength(1);
});
it.each(["triage-v3", "triage-v4"])(
	"opts into %s across both trials and restores the saved prompt on copy",
	async (version) => {
		const fetch = mount(false, version);
		await screen.findByText("Count connections");
		const picker = screen.getByLabelText<HTMLSelectElement>("Prompt version");
		expect(picker.value).toBe("triage-v2");
		fireEvent.change(picker, { target: { value: version } });
		fireEvent.click(screen.getByLabelText("Local 4b"));
		click(/Start run/);
		await screen.findByText(/Pool exhausted/);
		const post = fetch.mock.calls.find(([, init]) => init.method === "POST");
		expect(JSON.parse(String(post?.[1].body))).toMatchObject({
			models: ["4b", "8b"],
			retrieval: [true],
			prompt_version: version,
		});
		expect(screen.getAllByText("Prompt setting " + version)).toHaveLength(2);
		expect(
			screen.getByRole("button", {
				name: new RegExp("completed .*" + version),
			}),
		).toBeTruthy();
		fireEvent.change(picker, { target: { value: "triage-v2" } });
		click(/Copy setup/);
		expect(picker.value).toBe(version);
	},
);
it("loads three randomized previews without starting a job", async () => {
	const fetch = mount();
	await screen.findByText("Sale starts");
	fireEvent.change(screen.getByLabelText("Incident count"), {
		target: { value: "3" },
	});
	click(/Randomize/);
	await waitFor(() =>
		expect(screen.getAllByText("Sale starts")).toHaveLength(3),
	);
	expect(fetch.mock.calls.every(([, init]) => init.method === "GET")).toBe(
		true,
	);
});
it("blocks overlapping starts and requests a stop between trials", async () => {
	const fetch = mount(true);
	await screen.findByRole("button", { name: /Stop checkout/ });
	expect(
		screen.getByRole("button", { name: "Start run" }).hasAttribute("disabled"),
	).toBe(true);
	click(/Stop checkout/);
	await waitFor(() =>
		expect(fetch).toHaveBeenCalledWith(
			"/api/v1/runs/sample/cancel",
			expect.objectContaining({ method: "POST", body: "{}" }),
		),
	);
});
it("requires confirmation of the incident and report count", async () => {
	const fetch = vi.fn(async () => Response.json({ deleted: true }));
	vi.stubGlobal("fetch", fetch);
	const confirm = vi
		.spyOn(window, "confirm")
		.mockReturnValueOnce(false)
		.mockReturnValueOnce(true);
	const refresh = vi.fn(async () => {});
	render(
		<Manage
			id="sample"
			title="Test"
			kind="incidents"
			count={2}
			refresh={refresh}
		/>,
	);
	screen.getByRole("button", { name: "Rename" });
	click(/^Delete$/);
	expect(confirm).toHaveBeenCalledWith(
		expect.stringMatching(/Test.*sample.*2 reports and their review marks/),
	);
	expect(fetch).not.toHaveBeenCalled();
	click(/^Delete$/);
	await waitFor(() => expect(refresh).toHaveBeenCalledWith(true));
	expect(fetch).toHaveBeenCalledWith(
		"/api/v1/incidents/sample",
		expect.objectContaining({
			method: "DELETE",
			body: JSON.stringify({ confirm: "sample", count: 2 }),
		}),
	);
});

it("does not submit a missing seed", async () => {
	mount();
	await screen.findByText("Sale starts");
	fireEvent.change(screen.getByLabelText("Seed"), { target: { value: "" } });
	expect(
		screen.getByRole("button", { name: "Start run" }).hasAttribute("disabled"),
	).toBe(true);
});

import { Actual } from "../src/Workbench";

it("separates historical failures from rejected text", () => {
	const trial = {
		...run.trials[0],
		arm: "4b",
		model: "local",
		status: "invalid",
		grade: null,
		report: null,
	} as const;
	render(<Actual trial={trial} />);
	screen.getByText(/Historical trial/);
	screen.getByText(/Runbook coverage unknown/);
	render(
		<Actual
			differences
			trial={{
				...trial,
				coverage: {
					version: "it-sections-v1",
					label: "supported",
					state: "scored",
					total: 1,
					matched: [],
					missed: ["R01"],
				},
				trace: {
					sections: ["guide-A"],
					prompt_eval_count: 750,
					eval_count: 384,
					num_predict: 384,
					num_ctx: 4096,
					done_reason: "length",
				},
				diagnostic: {
					stage: "schema",
					code: "missing",
					rule: "Severity required",
					call: "response",
					payload: null,
					preview: "<img>",
					redacted: false,
					truncated: true,
				},
			}}
		/>,
	);
	screen.getByText(/configured output cap/);
	screen.getByText(/guide-A/);
	screen.getByText(/0\/1 relevant sections sent.*Missed R01/);
	screen.getByText("Severity required");
	screen.getByText("<img>");
});

it("posts both modes or observations alone, with no control model", async () => {
	for (const both of [true, false]) {
		const fetch = mount();
		await screen.findByText("Sale starts");
		await screen.findByText("No active run");
		for (const name of ["Local absent", "Local offline"])
			expect(screen.queryByLabelText(name)).toBeNull();
		fireEvent.click(screen.getByLabelText("Local candidate"));
		fireEvent.click(screen.getByLabelText("Without runbooks"));
		if (!both) fireEvent.click(screen.getByLabelText("With runbooks"));
		screen.getByText(both ? "4 trials / 12 maximum" : "2 trials / 12 maximum");
		click(/Start run/);
		await screen.findByText(/Pool exhausted/);
		const post = fetch.mock.calls.find(([, init]) => init.method === "POST");
		expect(JSON.parse(String(post?.[1].body))).toMatchObject({
			models: ["8b", "candidate"],
			retrieval: both ? [true, false] : [false],
		});
		cleanup();
	}
});
it("blocks over-limit runs and empty settings", async () => {
	mount();
	await screen.findByText("Sale starts");
	fireEvent.change(screen.getByLabelText("Incident count"), {
		target: { value: "3" },
	});
	const start = screen.getByRole<HTMLButtonElement>("button", {
		name: "Start run",
	});
	for (const choice of [
		"With runbooks",
		"Without runbooks",
		"Local candidate",
		"Local 4b",
		"With runbooks",
	]) {
		fireEvent.click(screen.getByLabelText(choice));
		if (choice === "With runbooks") expect(start.disabled).toBe(true);
	}
	screen.getByText("18 trials / 12 maximum");
	fireEvent.click(screen.getByLabelText("Local 4b"));
	await waitFor(() => expect(start.disabled).toBe(false));
});
it("retains an unregistered model by saved name until explicitly cleared", async () => {
	const saved = {
		...run,
		arms: ["local-old"],
		profiles: [{ id: "local-old", label: "demo:1b" }],
	};
	mount(false, undefined, saved);
	await screen.findByText(/Pool exhausted/);
	click(/Copy setup/);
	fireEvent.click(screen.getByLabelText("Local 4b"));
	screen.getByText(/Missing selection: demo:1b/);
	expect(
		screen.getByRole<HTMLButtonElement>("button", { name: "Start run" })
			.disabled,
	).toBe(true);
	click(/Clear unavailable/);
	expect(screen.queryByText(/Missing selection/)).toBeNull();
});
it("preserves sparse legacy pairs without silently adding trials", async () => {
	const fetch = mount(false, undefined, { ...run, arms: ["control", "8b"] });
	await screen.findByText(/Pool exhausted/);
	click(/Copy setup/);
	screen.getByText("Copied legacy pairs");
	await waitFor(() =>
		expect(
			screen.getByRole<HTMLButtonElement>("button", { name: "Start run" })
				.disabled,
		).toBe(false),
	);
	click(/Start run/);
	const post = fetch.mock.calls.find(([, init]) => init.method === "POST");
	expect(JSON.parse(String(post?.[1].body))).toEqual({
		scenario: "checkout",
		suite: "single",
		seed: 1,
		arms: ["control", "8b"],
		prompt_version: "triage-v2",
	});
});

it("marks new and legacy observations-only outputs as diagnostic in the inspector", async () => {
	const arms = ["control", "candidate-plain"];
	mount(false, undefined, {
		...run,
		arms,
		trials: run.trials.map((trial, i) => ({ ...trial, arm: arms[i] })),
	});
	await screen.findByText(/Pool exhausted/);
	expect(screen.getAllByText(/Diagnostic output and citations/)).toHaveLength(
		2,
	);
	expect(screen.queryByText(/Validated report and citations/)).toBeNull();
});

it("previews fixed inputs without triage controls and posts only case IDs", async () => {
	const fetch = mount();
	await screen.findByText("Count connections");
	fireEvent.change(screen.getByLabelText("Benchmark category"), {
		target: { value: "grounded" },
	});
	await screen.findByText("Sealed kits");
	expect(screen.queryByText("Runbook access")).toBeNull();
	expect(screen.queryByLabelText("Prompt version")).toBeNull();
	click(/Start run/);
	await screen.findByText(/Pool exhausted/);
	const post = fetch.mock.calls.find(([, init]) => init.method === "POST");
	expect(JSON.parse(String(post?.[1].body))).toEqual({
		scenario: "grounded",
		seed: 0,
		suite: "custom",
		suite_id: "grounded",
		cases: [{ id: "returns", seed: 0 }],
		models: ["8b"],
		prompt_version: "grounded-v1",
	});
});

it("keeps the experiment intact when changing the local theme", async () => {
	const fetch = mount();
	await screen.findByText("Count connections");
	const seed = screen.getByLabelText<HTMLInputElement>("Seed");
	fireEvent.change(seed, { target: { value: "15" } });
	const toggle = screen.getByRole("button", { name: "Dark mode" });
	fireEvent.click(toggle);
	expect(toggle.getAttribute("aria-pressed")).toBe("true");
	expect(document.documentElement.dataset.theme).toBe("dark");
	expect(localStorage.getItem("nest-theme")).toBe("dark");
	expect(seed.value).toBe("15");
	vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
		throw new Error("blocked");
	});
	fireEvent.click(toggle);
	expect(document.documentElement.dataset.theme).toBe("light");
	expect(fetch.mock.calls.some(([, init]) => init.method === "POST")).toBe(
		false,
	);
	localStorage.removeItem("nest-theme");
});

it("groups differences by evidence mode without changing results", async () => {
	mount(false, undefined, {
		...run,
		arms: ["control", "8b"],
		trials: [{ ...run.trials[0], arm: "control" }, run.trials[1]],
	});
	const toggle = await screen.findByRole("button", {
		name: "Show differences",
	});
	expect(toggle.getAttribute("aria-pressed")).toBe("false");
	fireEvent.click(toggle);
	expect(toggle.getAttribute("aria-pressed")).toBe("true");
	for (const name of ["With runbooks", "Without runbooks (diagnostic)"])
		screen.getByRole("heading", { name });
	expect(screen.getAllByText('Actual "high"')).toHaveLength(2);
	expect(screen.getAllByText('Expected "critical"')).toHaveLength(2);
	expect(screen.getAllByText("2 matching fields hidden")).toHaveLength(2);
	expect(screen.getAllByText("Wrong severity")).toHaveLength(2);
	expect(screen.getAllByText(/^fake .*Fake .* rules only/)).toHaveLength(2);
	fireEvent.click(toggle);
	expect(screen.queryByText("2 matching fields hidden")).toBeNull();
});

it("distinguishes missing fields from null, abstention and missing references", () => {
	const trial = {
		...run.trials[0],
		arm: "4b-direct",
		incident: { id: "example", title: "Returns", input: "Question" },
		expected: { answer: null, citation: null },
		status: "done",
		grade: { verdict: "pass", reason: "Correct abstention" },
		report: {
			output: { answer: null, citation: null },
			inspection: { mode: "ollama", payload: { prompt: "Question" } },
		},
	} as const;
	const { rerender } = render(<Actual differences trial={trial} />);
	screen.getByText("All compared fields match");
	screen.getByText(/Actual output .*abstained/);
	screen.getByText("Request payload");
	rerender(
		<Actual
			differences
			trial={{
				...trial,
				report: { ...trial.report, output: { answer: null } },
				grade: null,
			}}
		/>,
	);
	screen.getByText("Actual Missing");
	screen.getByText("Expected null");
	rerender(
		<Actual
			differences
			trial={{
				...trial,
				expected: null,
				grade: { verdict: "ungraded", reason: "No reference" },
			}}
		/>,
	);
	screen.getByText("ungraded");
	screen.getByText("No expected output. Showing all fields.");
	expect(screen.queryByText("All compared fields match")).toBeNull();
	for (const status of ["invalid", "timeout", "cancelled"] as const) {
		rerender(
			<Actual
				differences
				trial={{ ...trial, report: null, status, grade: null }}
			/>,
		);
		screen.getByText(status);
		expect(screen.queryByText("All compared fields match")).toBeNull();
	}
});

it("validates titles and returns focus to history after deleting a run", async () => {
	mount(false, "triage-v2", run);
	await screen.findByText("Rename or delete run");
	fireEvent.click(screen.getByText("Rename or delete run"));
	const input = screen.getByLabelText(/Fictional title/);
	fireEvent.change(input, { target: { value: "Sample!" } });
	expect(input.getAttribute("aria-invalid")).toBe("true");
	expect(
		screen.getByRole<HTMLButtonElement>("button", { name: "Save title" })
			.disabled,
	).toBe(true);
	const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
	click(/Delete run/);
	await screen.findByText(/No runs yet/);
	expect(confirm).toHaveBeenCalledWith(
		expect.stringMatching(/checkout.*sample.*2 trials/),
	);
	expect(document.activeElement).toBe(
		screen.getByRole("region", { name: "Run history" }),
	);
	expect(screen.getByText(/Deleted checkout/)).toBeTruthy();
});

it("clears a missing legacy model without expanding the remaining comparison", () => {
	const setup = {
		models: ["4b", "8b"],
		retrieval: [false, true],
		legacy: ["control", "8b"],
	} as Setup;
	expect(clearMissing(setup, ["4b"])).toMatchObject({
		legacy: ["8b"],
		models: ["8b"],
		retrieval: [true],
	});
});
