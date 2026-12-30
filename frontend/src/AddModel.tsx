import { useRef, useState } from "react";
import { api, type Profile } from "./api";

type Inventory = {
	candidates: { candidate: string; tag: string; digest: string }[];
	limited: boolean;
};

export function AddModel({
	blocked,
	register,
	registeredIds,
}: {
	registeredIds: string[];
	blocked: boolean;
	register: (candidate: string) => Promise<Profile>;
}) {
	const [inventory, setInventory] = useState<Inventory>();
	const [selection, select] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [added, setAdded] = useState<Profile>();
	const trigger = useRef<HTMLButtonElement>(null);
	const selected = inventory?.candidates.find((p) => p.candidate === selection);

	async function act(candidate?: string) {
		if (busy || blocked) return;
		setBusy(true);
		setError("");
		setAdded(undefined);
		try {
			if (candidate) {
				setAdded(await register(candidate));
			} else {
				setInventory(await api<Inventory>("/models/candidates"));
			}
		} catch (e) {
			setError(e instanceof Error ? e.message : "Check Ollama and try again.");
		} finally {
			setBusy(false);
		}
	}
	function close() {
		setInventory(undefined);
		select("");
		setError("");
		trigger.current?.focus();
	}
	return (
		<div className="stack registration">
			<button
				type="button"
				className="secondary"
				ref={trigger}
				aria-expanded={!!inventory}
				aria-disabled={busy || (!inventory && blocked)}
				onClick={() => {
					if (busy) return;
					if (inventory) close();
					else void act();
				}}
			>
				{inventory ? "Close model picker" : "Add model"}
			</button>
			<small>
				Already installed another model on this Ollama server? Register up to
				eight trusted local profiles. Wait for runs and downloads to finish
				first.
			</small>
			<div role="status">
				{busy
					? "Checking local model information…"
					: added &&
						registeredIds.includes(added.id) && (
							<>{added.label} registered. Check availability in Workbench.</>
						)}
			</div>
			{error && (
				<p role="alert">{error} Reopen the picker to refresh available tags.</p>
			)}
			{inventory && (
				<div className="stack">
					<p>
						Only simple local name:tag entries are supported. Curated and
						registered models and duplicate digests are excluded.
						Registration checks completion
						metadata and a chat template. Hardware needs, licensing and
						structured output compatibility are unverified.
					</p>
					{inventory.limited && (
						<strong>Only part of the local inventory is shown.</strong>
					)}
					{inventory.candidates.length ? (
						<>
							<label>
								Installed model
								<select
									value={selection}
									disabled={busy || blocked}
									onChange={(event) => select(event.target.value)}
								>
									<option value="">Choose a local tag</option>
									{inventory.candidates.map((p) => (
										<option key={p.candidate} value={p.candidate}>
											{p.tag}
										</option>
									))}
								</select>
							</label>
							{selected && (
								<small>
									Digest to pin: <code>{selected.digest}</code>
								</small>
							)}
							<button
								type="button"
								className="primary"
								disabled={!selected || busy || blocked}
								onClick={() => {
									const candidate = selected?.candidate;
									close();
									if (candidate) void act(candidate);
								}}
							>
								Register model
							</button>
						</>
					) : (
						<strong>No additional local tags available.</strong>
					)}
					<details>
						<summary>How to install another local model</summary>
						<p>
							Optional download example. When all runs and transfers are idle,
							use the same Compose project and options as startup. Check disk,
							memory and license first. Never retag during a run. Reopen this
							picker after installation.
						</p>
						<code>docker compose exec ollama ollama pull llama3.2:1b</code>
					</details>
				</div>
			)}
		</div>
	);
}
