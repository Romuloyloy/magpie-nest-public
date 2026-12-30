import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Models } from "../src/Models";
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});
function mockDialog() {
	const dialog = document.querySelector("dialog") as HTMLDialogElement;
	dialog.showModal = () => {
		dialog.open = true;
	};
	dialog.close = () => {
		dialog.open = false;
		dialog.dispatchEvent(new Event("close"));
	};
}
const profile = { id: "4b", label: "Small", tag: "example", digest: "abc" };
const local = {
	id: "local-test",
	tag: "demo:1b",
	label: "demo:1b",
	digest: "abc123",
	registered: true,
	status: "installed",
};
const choices = {
	candidates: [{ candidate: "opaque", tag: local.tag, digest: local.digest }],
	limited: false,
};
it("only looks up tags on demand and registers the explicit choice", async () => {
	const fetch = vi
		.fn()
		.mockImplementationOnce(() => inventory("installed"))
		.mockResolvedValueOnce(Response.json(choices))
		.mockResolvedValueOnce(Response.json(local))
		.mockResolvedValueOnce(Response.json({ profiles: [local] }));
	vi.stubGlobal("fetch", fetch);
	render(<Models />);
	const add = await screen.findByText("Add model");
	expect(fetch).toHaveBeenCalledTimes(1);
	fireEvent.click(add);
	const picker = await screen.findByRole("combobox");
	expect(fetch.mock.calls[1][0]).toBe("/api/v1/models/candidates");
	const submit = screen.getByRole<HTMLButtonElement>("button", {
		name: "Register model",
	});
	expect(submit.disabled).toBe(true);
	fireEvent.change(picker, { target: { value: "opaque" } });
	screen.getByText(local.digest);
	fireEvent.click(submit);
	await screen.findByText(/registered\. Check availability/);
	expect(document.activeElement).toBe(add);
	expect(fetch.mock.calls[2]).toMatchObject([
		"/api/v1/models/register",
		{ method: "POST", body: JSON.stringify({ candidate: "opaque" }) },
	]);
});
it("shows an empty picker, then a conflict on stale selection", async () => {
	const fetch = vi
		.fn()
		.mockImplementationOnce(() => inventory("installed"))
		.mockResolvedValueOnce(Response.json({ candidates: [], limited: true }))
		.mockResolvedValueOnce(Response.json(choices))
		.mockResolvedValueOnce(
			Response.json({ detail: "Tag changed" }, { status: 409 }),
		)
		.mockImplementation(() => inventory("installed"));
	vi.stubGlobal("fetch", fetch);
	render(<Models />);
	const add = await screen.findByText("Add model");
	fireEvent.click(add);
	await screen.findByText(/No additional local/);
	screen.getByText(/Only part of/);
	fireEvent.click(add);
	fireEvent.click(add);
	fireEvent.change(await screen.findByRole("combobox"), {
		target: { value: "opaque" },
	});
	fireEvent.click(screen.getByText("Register model"));
	await screen.findByText(/Tag changed/);
	expect(fetch).toHaveBeenCalledTimes(5);
});
it.each(["installed", "missing", "changed"])(
	"unregisters %s by id without weight controls",
	async (status) => {
		const fetch = vi
			.fn()
			.mockResolvedValueOnce(
				Response.json({ profiles: [{ ...local, status }] }),
			)
			.mockResolvedValueOnce(Response.json({ deleted: true }))
			.mockImplementation(() => inventory("installed"));
		vi.stubGlobal("fetch", fetch);
		render(<Models />);
		mockDialog();
		const unregister = await screen.findByText("Unregister");
		expect(screen.queryByText(/^(Remove|Download)$/)).toBeNull();
		fireEvent.click(unregister);
		screen.getByText(/weights stay installed/);
		fireEvent.click(screen.getByText("Keep model"));
		expect(fetch).toHaveBeenCalledTimes(1);
		fireEvent.click(unregister);
		fireEvent.click(screen.getByText("Confirm unregister"));
		await screen.findByText("Small");
		expect(fetch.mock.calls[1]).toMatchObject([
			"/api/v1/models/registrations/local-test",
			{ method: "DELETE", body: "{}" },
		]);
	},
);
function inventory(status: string) {
	return Promise.resolve({
		ok: true,
		json: async () => ({ profiles: [{ ...profile, status }], job: null }),
	});
}
it("only downloads on request and confirms the exact installation before removal", async () => {
	const fetch = vi
		.fn()
		.mockImplementationOnce(() => inventory("missing"))
		.mockImplementation(() => inventory("installed"));
	vi.stubGlobal("fetch", fetch);
	render(<Models />);
	const download = await screen.findByRole("button", {
		name: "Download Small",
	});
	expect(fetch).toHaveBeenCalledTimes(1);
	fireEvent.click(download);
	const remove = await screen.findByRole("button", { name: "Remove Small" });
	expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({
		id: "4b",
		action: "download",
	});
	mockDialog();
	fireEvent.click(remove);
	fireEvent.click(screen.getByText("Keep model"));
	expect(fetch).toHaveBeenCalledTimes(3);
	fireEvent.click(remove);
	fireEvent.click(screen.getByText("Confirm removal"));
	await waitFor(() => expect(fetch).toHaveBeenCalledTimes(5));
	expect(JSON.parse(fetch.mock.calls[3][1].body)).toEqual({
		id: "4b",
		action: "remove",
		confirm_digest: "abc",
	});
});
it.each(["unknown", "fake"])("disables mutations for %s", async (status) => {
	vi.stubGlobal("fetch", () => inventory(status));
	render(<Models />);
	await screen.findByText("Small");
	expect(screen.queryByRole("button")).toBeNull();
});

it("rejoins a transfer and cancels only its operation", async () => {
	const job = {
		id: "4b",
		action: "download",
		active: true,
		message: "Current layer",
		operation: "one",
		completed: 500,
		total: 2000,
	};
	const fetch = vi
		.fn()
		.mockResolvedValueOnce({
			ok: true,
			json: async () => ({
				profiles: [{ ...profile, status: "missing" }],
				job,
			}),
		})
		.mockImplementation(() => inventory("missing"));
	vi.stubGlobal("fetch", fetch);
	render(<Models />);
	const bar = await screen.findByRole("progressbar");
	expect(bar.getAttribute("value")).toBe("25");
	mockDialog();
	fireEvent.click(screen.getByText("Cancel download"));
	fireEvent.click(screen.getByText("Keep downloading"));
	expect(fetch).toHaveBeenCalledTimes(1);
	fireEvent.click(screen.getByText("Cancel download"));
	fireEvent.click(screen.getByText("Confirm cancellation"));
	await screen.findByRole("button", { name: "Download Small" });
	expect(fetch.mock.calls[1][1]).toMatchObject({
		method: "DELETE",
		body: JSON.stringify({ operation: "one" }),
	});
});

it.each([true, false])(
	"withdraws confirmation on status change, inventory reachable %s",
	async (reachable) => {
		const fetch = vi
			.fn()
			.mockResolvedValueOnce({
				ok: true,
				json: async () => ({
					profiles: [{ ...profile, status: "missing", experimental: true }],
					job: {
						id: "4b",
						action: "download",
						operation: "two",
						active: true,
						message: "Connecting",
					},
				}),
			})
			.mockImplementation(() =>
				reachable ? inventory("installed") : Promise.reject(new Error()),
			);
		vi.stubGlobal("fetch", fetch);
		render(<Models />);
		mockDialog();
		fireEvent.click(await screen.findByText("Cancel download"));
		expect(screen.queryByText(/experimental/i)).toBeNull();
		screen.getByText("Confirm cancellation").focus();
		await screen.findByText(
			reachable ? /This model is installed/ : /Download status unavailable/,
			{},
			{ timeout: 3000 },
		);
		await waitFor(() =>
			expect(document.activeElement).toBe(screen.getByText("Close")),
		);
		expect(screen.queryByText("Confirm cancellation")).toBeNull();
		fireEvent.click(screen.getByText("Close"));
		expect(document.activeElement).toBe(
			screen.getByText(reachable ? "Small" : "Local model storage"),
		);
		expect(fetch.mock.calls.every(([, opts]) => opts.method === "GET")).toBe(
			true,
		);
	},
);

it("queues, rejoins and drops a waiting entry without confirming or stopping the active pull", async () => {
	const active = {
		id: "4b",
		operation: "one",
		action: "download",
		active: true,
		message: "Downloading",
	};
	const waiting = { id: "8b", operation: "two" };
	const profiles = [
		{ ...profile, status: "missing" },
		{ ...profile, id: "8b", label: "Medium", status: "missing" },
		{ ...profile, id: "large", label: "Large", status: "installed" },
	];
	const snapshot = (queue: (typeof waiting)[]) => ({
		ok: true,
		json: async () => ({
			profiles,
			job: active,
			queue,
			outcomes: { "8b": { message: "Change unverified" } },
		}),
	});
	const fetch = vi
		.fn()
		.mockResolvedValueOnce(snapshot([]))
		.mockResolvedValueOnce(snapshot([waiting]))
		.mockResolvedValueOnce(snapshot([waiting]))
		.mockResolvedValueOnce(snapshot([waiting]))
		.mockResolvedValue(snapshot([]));
	vi.stubGlobal("fetch", fetch);
	const first = render(<Models />);
	await screen.findByText(/Last result: Change unverified/);
	expect(
		screen
			.getByRole("button", { name: "Remove Large" })
			.hasAttribute("disabled"),
	).toBe(true);
	fireEvent.click(
		screen.getByRole("button", { name: "Queue download Medium" }),
	);
	await screen.findByText("Queued #1");
	expect(fetch.mock.calls[1][1]).toMatchObject({
		method: "POST",
		body: JSON.stringify({ id: "8b", action: "download" }),
	});
	first.unmount();
	render(<Models />);
	fireEvent.click(
		await screen.findByRole("button", { name: "Remove from queue: Medium" }),
	);
	await screen.findByRole("button", { name: "Queue download Medium" });
	expect(fetch.mock.calls[4]).toMatchObject([
		"/api/v1/models/queue",
		{ method: "DELETE", body: JSON.stringify({ operation: "two" }) },
	]);
	expect(screen.queryByRole("dialog")).toBeNull();
	expect(screen.getByRole("progressbar")).toBeTruthy();
});

it("withdraws stale confirmation when the next model starts", async () => {
	const snapshot = (operation: string, id: string) => ({
		ok: true,
		json: async () => ({
			profiles: [
				{ ...profile, status: "missing" },
				{ ...profile, id: "8b", label: "Medium", status: "missing" },
			],
			job: {
				operation,
				id,
				action: "download",
				active: true,
				message: "Connecting",
			},
		}),
	});
	const fetch = vi
		.fn()
		.mockResolvedValueOnce(snapshot("one", "4b"))
		.mockResolvedValue(snapshot("two", "8b"));
	vi.stubGlobal("fetch", fetch);
	render(<Models />);
	mockDialog();
	fireEvent.click(await screen.findByText("Cancel download"));
	await screen.findByText(/can no longer be canceled/, {}, { timeout: 3000 });
	expect(screen.queryByText("Confirm cancellation")).toBeNull();
	expect(fetch.mock.calls.every(([, opts]) => opts.method === "GET")).toBe(
		true,
	);
});

it("refreshes an idle snapshot invalidated by a completion during discovery", async () => {
	const fetch = vi
		.fn()
		.mockResolvedValueOnce({
			ok: true,
			json: async () => ({
				profiles: [{ ...profile, status: "missing" }],
				job: null,
				refresh: true,
			}),
		})
		.mockImplementation(() => inventory("installed"));
	vi.stubGlobal("fetch", fetch);
	render(<Models />);
	await screen.findByRole("button", { name: "Remove Small" });
	expect(fetch).toHaveBeenCalledTimes(2);
});
