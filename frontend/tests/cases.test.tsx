import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Cases } from "../src/Cases";
import { Workbench } from "../src/Workbench";
import type { Catalog } from "../src/api";

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});
const id = "import-123";
const file = {
	version: "magpie-cases-v1",
	name: "Markup",
	instruction: "Count tags.",
	cases: ["custom", "constructor", "third"].map((slug) => ({
		id: slug,
		title: "Count",
		input: "<b>text</b>",
		expected: "2",
	})),
};
const core = {
	id: "grounded",
	label: "Grounded",
	version: "grounded-v1",
	cases: [{ id: "sample", title: "Sample", scenario: "grounded", seed: 0 }],
};
const catalog: Catalog = {
	model: "fake",
	scenarios: [],
	default_model: "test",
	max_trials: 12,
	models: [
		{
			id: "test",
			family: "Fixture",
			label: "Fixture",
			size: "4B",
			tag: "test",
			quantization: "Q4",
			source: "Fixture",
			license: "Example",
			experimental: false,
			status: "fake",
			digest: null,
			runtime: "Fake",
		},
	],
	case_suites: [
		core,
		{
			id,
			imported: true,
			label: file.name,
			version: file.version,
			instruction: file.instruction,
			cases: file.cases.map(({ id: slug, title, input }) => ({
				id: slug,
				title,
				input,
				seed: 0,
				scenario: id,
			})),
		},
	],
};

it("shows the full filename and singular count while importing into an empty collection", async () => {
	const single = { ...file, cases: file.cases.slice(0, 1) };
	vi.stubGlobal("fetch", async () => Response.json(single));
	render(
		<Cases catalog={{ ...catalog, case_suites: [core] }} refresh={vi.fn()} />,
	);
	expect(screen.getByText(/No imported categories yet/)).toBeTruthy();
	fireEvent.click(screen.getByText("Import category"));
	expect(screen.queryByText(/No imported categories yet/)).toBeNull();
	const name = "long-filename-".repeat(8) + ".json";
	fireEvent.change(screen.getByLabelText("Category file"), {
		target: { files: [new File([JSON.stringify(single)], name)] },
	});
	expect(screen.getByText(name)).toBeTruthy();
	expect(await screen.findByText("Markup / 1 case")).toBeTruthy();
});

it("validates the original bytes and commits only the reviewed file", async () => {
	const refresh = vi.fn();
	const fetcher = vi.fn(async (_path: string, _options: RequestInit) =>
		Response.json(file),
	);
	vi.stubGlobal("fetch", fetcher);
	render(<Cases catalog={catalog} refresh={refresh} />);
	fireEvent.click(screen.getByText("Import category"));
	const upload = screen.getByLabelText("Category file");
	fireEvent.change(upload, {
		target: { files: [new File(["bad"], "sample.txt")] },
	});
	expect(screen.getByRole("alert").textContent).toContain(".json");
	expect(fetcher).not.toHaveBeenCalled();
	const original = new File([JSON.stringify(file)], "sample.json");
	fireEvent.change(upload, { target: { files: [original] } });
	await screen.findByText("Confirm import");
	expect(screen.getAllByText("<b>text</b>")).toHaveLength(3);
	expect(fetcher.mock.calls[0][0]).toBe("/api/v1/categories/validate");
	expect(fetcher.mock.calls[0][1].body).toBe(original);
	expect(refresh).not.toHaveBeenCalled();
	fireEvent.click(screen.getByText("Confirm import"));
	await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
	expect(fetcher.mock.calls[1][0]).toBe("/api/v1/categories");
	expect(fetcher.mock.calls[1][1].body).toBe(original);
});

it("ignores a late valid preview after a duplicate-key file is chosen", async () => {
	let resolve!: (r: Response) => void;
	const slow = new Promise<Response>((r) => {
		resolve = r;
	});
	const fetcher = vi
		.fn()
		.mockReturnValueOnce(slow)
		.mockResolvedValueOnce(
			Response.json(
				{ detail: "cases[0].expected duplicate key" },
				{ status: 422 },
			),
		);
	vi.stubGlobal("fetch", fetcher);
	render(<Cases catalog={catalog} refresh={vi.fn()} />);
	fireEvent.click(screen.getByText("Import category"));
	for (const data of [
		JSON.stringify(file),
		'{"expected":"x","expected":"y"}',
	]) {
		fireEvent.change(screen.getByLabelText("Category file"), {
			target: { files: [new File([data], "case.json")] },
		});
	}
	await screen.findByText(/duplicate key/);
	resolve(Response.json(file));
	await slow;
	expect(screen.queryByText("Confirm import")).toBeNull();
});

it("only offers deletion for imports and honors dismissal", async () => {
	const fetcher = vi.fn(async () => Response.json({ deleted: true }));
	vi.stubGlobal("fetch", fetcher);
	const refresh = vi.fn();
	render(<Cases catalog={catalog} refresh={refresh} />);
	const dialog = document.querySelector("dialog") as HTMLDialogElement;
	dialog.showModal = () => {
		dialog.open = true;
	};
	dialog.close = () => {
		dialog.open = false;
		fireEvent(dialog, new Event("close"));
	};
	const del = screen.getByRole("button", { name: /^Delete / });
	fireEvent.click(del);
	fireEvent.click(screen.getByText("Keep category"));
	expect(fetcher).not.toHaveBeenCalled();
	fireEvent.click(del);
	fireEvent.click(screen.getByText("Delete category"));
	await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
	expect(fetcher).toHaveBeenCalledWith(
		"/api/v1/categories/import-123",
		expect.objectContaining({ method: "DELETE", body: "{}" }),
	);
});

it("runs direct imported cases by ID and requires explicit recovery after deletion", async () => {
	const fetcher = vi.fn(async (_path: string, options: RequestInit) =>
		Response.json(options.method === "GET" ? { items: [] } : { id: "test" }),
	);
	vi.stubGlobal("fetch", fetcher);
	const { rerender } = render(<Workbench catalog={catalog} revision={1} />);
	await screen.findByText("No active run");
	const select = screen.getByLabelText("Benchmark category");
	fireEvent.change(select, { target: { value: id } });
	const count = screen.getByLabelText("Case count");
	expect(within(count).getAllByRole("option")).toHaveLength(2);
	fireEvent.change(count, { target: { value: "3" } });
	fireEvent.click(screen.getByText("Randomize / reroll"));
	expect(screen.queryByText("Custom case")).toBeNull();
	expect(screen.queryByText("Runbook access")).toBeNull();
	fireEvent.click(screen.getByText("Start run"));
	const post = fetcher.mock.calls.find(
		([, options]) => options.method === "POST",
	);
	const body = JSON.parse(String(post?.[1].body));
	expect(body).toMatchObject({
		suite_id: id,
		suite: "custom",
		prompt_version: file.version,
		models: ["test"],
	});
	expect(body.cases).toEqual(
		expect.arrayContaining(file.cases.map((c) => ({ id: c.id, seed: 0 }))),
	);
	expect(body.retrieval).toBeUndefined();
	expect(body.custom_input).toBeUndefined();
	rerender(
		<Workbench catalog={{ ...catalog, case_suites: [core] }} revision={2} />,
	);
	expect(screen.getByText(/no longer available/)).toBeTruthy();
	expect(screen.getByText("Start run").hasAttribute("disabled")).toBe(true);
	fireEvent.change(select, { target: { value: core.id } });
	expect(screen.getByText("Custom case")).toBeTruthy();
	await waitFor(() =>
		expect(screen.getByText("Start run").hasAttribute("disabled")).toBe(false),
	);
});
