import { useEffect, useState, useRef } from "react";
import { api, type Profile } from "./api";
import { AddModel } from "./AddModel";

export type Inventory = {
	profiles: Profile[];
	refresh?: boolean;
	queue: { id: string; operation: string }[];
	outcomes: Record<string, { message: string }>;
	job: {
		active: boolean;
		id: string;
		message: string;
		operation: string;
		action: "download" | "remove";
		total: number | null;
		completed: number | null;
		canceling: boolean;
		finalizing: boolean;
	} | null;
};

export function Models() {
	const [inventory, setInventory] = useState<Inventory>();
	const [error, setError] = useState("");
	const [pending, setPending] = useState(false);
	const changing = useRef(false);
	const dialog = useRef<HTMLDialogElement>(null);
	const [chosen, choose] = useState<{ profile: Profile; operation?: string }>();
	useEffect(() => {
		if (chosen) dialog.current?.showModal();
	}, [chosen]);
	const [version, reload] = useState(0);

	// Only poll while active. Each refresh invalidates earlier responses.
	// biome-ignore lint/correctness/useExhaustiveDependencies: version requests a fresh snapshot
	useEffect(() => {
		let stopped = false;
		let timer: number;
		async function read() {
			try {
				const data = await api<Inventory>("/models");
				if (stopped || changing.current) return;
				if (data.refresh) {
					timer = window.setTimeout(read, 300);
					return;
				}
				setInventory(data);
				setPending(false);
				if (data.job?.active) timer = window.setTimeout(read, 1200);
			} catch {
				if (!stopped && !changing.current) {
					if (document.activeElement?.closest(".model-list"))
						heading.current?.focus();
					setInventory(undefined);
					setPending(false);
					setError(
						"Inventory unavailable. Check the local services and refresh.",
					);
				}
			}
		}
		void read();
		return () => {
			stopped = true;
			window.clearTimeout(timer);
		};
	}, [version]);

	async function register(candidate: string) {
		if (changing.current)
			throw new Error("Another model change is in progress.");
		changing.current = true;
		setPending(true);
		setError("");
		try {
			return await api<Profile>("/models/register", "POST", { candidate });
		} finally {
			changing.current = false;
			reload((v) => v + 1);
		}
	}

	async function change(p: Profile, stop?: string, waiting = false) {
		if (changing.current) return;
		changing.current = true;
		document.getElementById("profile-" + p.id)?.focus();
		const remove = p.status === "installed";
		setPending(true);
		setError("");
		try {
			if (p.registered) {
				heading.current?.focus();
				await api(
					"/models/registrations/" + encodeURIComponent(p.id),
					"DELETE",
					{},
				);
				return;
			}
			await api(
				waiting ? "/models/queue" : "/models",
				stop ? "DELETE" : "POST",
				stop
					? { operation: stop }
					: remove
						? { id: p.id, action: "remove", confirm_digest: p.digest }
						: { id: p.id, action: "download" },
			);
		} catch (e) {
			setError(
				e instanceof Error ? e.message : "Check the local runtime and refresh.",
			);
		} finally {
			changing.current = false;
			reload((v) => v + 1);
		}
	}

	const queue = inventory?.queue ?? [];
	const job = inventory?.job;
	const progress = job?.active && job.action === "download" ? job : null;
	const percent =
		progress?.total && progress.completed !== null
			? Math.floor((1000 * progress.completed) / progress.total) / 10
			: undefined;
	const active = inventory?.profiles.find((p) => p.id === job?.id);
	const stopping = chosen?.operation;
	const stale =
		stopping &&
		(progress?.operation !== stopping ||
			progress.canceling ||
			progress.finalizing);
	const dismiss = useRef<HTMLButtonElement>(null);
	const heading = useRef<HTMLHeadingElement>(null);
	useEffect(() => {
		if (stale && dialog.current?.open) dismiss.current?.focus();
	}, [stale]);
	const installed = inventory?.profiles.some(
		(p) => p.id === chosen?.profile.id && p.status === "installed",
	);
	return (
		<section className="stack model-manager">
			<div className="panel stack">
				<h2 ref={heading} tabIndex={-1}>
					Local model storage
				</h2>
				<p>
					Downloads are optional. Start with Qwen3 4B for lower memory use.
					Allow extra disk space and memory beyond the estimated download.
					Installed verifies a local tag and digest. Speed and fit depend on
					your hardware.
				</p>
				<p>
					Downloads run in order, even if you close this tab. Restarting the app
					service clears the queue. Failures and cancellations advance to the
					next model. Wait for downloads to finish before removing models or
					running benchmarks in <a href="#workbench">Workbench</a>.
				</p>
				{inventory?.profiles.some((p) => p.status === "fake") && (
					<strong>
						Fake provider: simulated choices only. Model management is disabled.
					</strong>
				)}
				{inventory?.profiles.some((p) => p.status === "unknown") && (
					<strong>
						Some models could not be verified. Check the Ollama service and
						refresh. For registered models, check whether multiple tags point
						to the same digest.
					</strong>
				)}
				<div role="status">
					{job && active
						? (job.active ? "" : "Last operation: ") +
							active.label +
							" / " +
							(progress?.total ? "Downloading layers" : job.message)
						: !inventory && !error
							? "Checking local inventory..."
							: ""}
				</div>
				<div aria-live="polite" aria-atomic="true">
					{queue.length > 0 && (
						<div>
							<strong>Download queue ({queue.length} waiting)</strong>
							<ol>
								{queue.map((entry) => (
									<li key={entry.operation}>
										{inventory?.profiles.find((p) => p.id === entry.id)?.label}
									</li>
								))}
							</ol>
						</div>
					)}
				</div>
				{error && <p role="alert">{error}</p>}
				{inventory?.profiles.some(
					(p) =>
						p.status === "installed" ||
						p.status === "missing" ||
						p.status === "changed",
				) && (
					<AddModel
						blocked={pending || !!job?.active || queue.length > 0}
						register={register}
						registeredIds={inventory.profiles
							.filter((p) => p.registered)
							.map((p) => p.id)}
					/>
				)}
			</div>
			<div className="model-list">
				{inventory?.profiles.map((p) => {
					if (p.registered)
						return (
							<article key={p.id} className="panel stack">
								<span className="eyebrow">Registered / {p.status}</span>
								<h3 id={"profile-" + p.id} tabIndex={-1}>
									{p.label}
								</h3>
								<p>
									Hardware fit and structured responses unverified. Check the
									model license before use.
								</p>
								{(p.status === "changed" || p.status === "missing") && (
									<strong>
										Original digest unavailable. Restore the exact tag and
										digest or unregister and add a new profile.
									</strong>
								)}
								<small>
									Pinned digest: <code>{p.digest}</code>
								</small>
								<button
									type="button"
									className="secondary"
									disabled={pending || job?.active || queue.length > 0}
									aria-label={"Unregister " + p.label}
									onClick={() => choose({ profile: p })}
								>
									Unregister
								</button>
							</article>
						);
					const installed = p.status === "installed";
					const position = queue.findIndex((entry) => entry.id === p.id);
					const waiting = queue[position];
					const result = inventory.outcomes?.[p.id];
					const action = installed
						? "Remove"
						: progress
							? "Queue download"
							: "Download";
					return (
						<article key={p.id} className="panel stack">
							<span className="eyebrow">
								{p.status === "missing" ? "Not installed" : p.status}
							</span>
							<h3 id={"profile-" + p.id} tabIndex={-1}>
								{p.label}
							</h3>
							{progress?.id === p.id && (
								<div className="transfer stack">
									<strong>
										{progress.message}
										{percent !== undefined && " (" + percent + "%)"}
									</strong>
									<progress
										aria-label={"Current layer for " + p.label}
										max={100}
										value={percent}
									/>
									{!progress.finalizing && (
										<>
											<small>
												Ollama may keep partial files for retry after
												cancellation.
											</small>
											<button
												className="secondary"
												type="button"
												disabled={pending || progress.canceling}
												onClick={() =>
													choose({ profile: p, operation: progress.operation })
												}
											>
												Cancel download
											</button>
										</>
									)}
								</div>
							)}
							{waiting ? (
								<div className="transfer stack">
									<strong>Queued #{position + 1}</strong>
									<button
										type="button"
										className="secondary"
										aria-label={"Remove from queue: " + p.label}
										disabled={pending}
										onClick={() => void change(p, waiting.operation, true)}
									>
										Remove from queue
									</button>
								</div>
							) : (
								result &&
								!(job?.active && job.id === p.id) && (
									<p>Last result: {result.message}</p>
								)
							)}
							<code>{p.tag}</code>
							<strong>
								~{p.download} / {p.quantization}
							</strong>
							<p>{p.placement}</p>
							<details>
								<summary>Runtime and license</summary>
								<p>{p.runtime}</p>
								<a href={p.source} target="_blank" rel="noreferrer">
									{p.license} / Ollama registry
								</a>
							</details>
							{!waiting &&
								progress?.id !== p.id &&
								(installed || p.status === "missing") && (
									<button
										type="button"
										className={installed ? "secondary" : "primary"}
										aria-label={action + " " + p.label}
										disabled={
											pending || (job?.active && (installed || !progress))
										}
										onClick={() => {
											if (installed) {
												choose({ profile: p });
											} else void change(p);
										}}
									>
										{action}
									</button>
								)}
						</article>
					);
				})}
			</div>
			<dialog
				onClose={() => {
					if (stale)
						(
							document.getElementById("profile-" + chosen?.profile.id) ??
							heading.current
						)?.focus();
					choose(undefined);
				}}
				ref={dialog}
				aria-labelledby="remove-heading"
				aria-describedby="remove-copy"
				className="remove-model"
			>
				{chosen && (
					<div className="stack">
						<h2 id="remove-heading">
							{stale
								? "Download update for"
								: stopping
									? "Cancel download for"
									: chosen.profile.registered
										? "Unregister"
										: "Remove"}{" "}
							{chosen.profile.label}
							{stale ? "" : "?"}
						</h2>
						<p id="remove-copy" aria-live="polite">
							{chosen.profile.registered ? (
								"This removes the profile from Workbench. The weights stay installed in Ollama. Saved runs stay readable. Registering again creates a new profile."
							) : stale ? (
								!inventory ? (
									"Download status unavailable. No cancellation was sent. Close and refresh to check the transfer."
								) : installed ? (
									"This model is installed. No cancellation was sent."
								) : (
									"This transfer can no longer be canceled. Check its latest status in Models."
								)
							) : stopping ? (
								"This stops the transfer. Any waiting downloads will continue. Ollama may keep partial files and reuse them when you retry. Abandoned downloads can take up disk space."
							) : (
								<>
									This removes {chosen.profile.tag} for everyone using this
									local Ollama volume. Saved results stay available. To run it
									again you will need to download it.
								</>
							)}
						</p>
						<button
							type="button"
							className="secondary"
							ref={dismiss}
							onClick={() => dialog.current?.close()}
						>
							{stale ? "Close" : stopping ? "Keep downloading" : "Keep model"}
						</button>
						{!stale && (
							<button
								type="button"
								className="primary"
								onClick={() => {
									dialog.current?.close();

									void change(chosen.profile, chosen.operation);
								}}
							>
								{stopping
									? "Confirm cancellation"
									: chosen.profile.registered
										? "Confirm unregister"
										: "Confirm removal"}
							</button>
						)}
					</div>
				)}
			</dialog>
		</section>
	);
}
