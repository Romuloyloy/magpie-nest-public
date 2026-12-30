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
