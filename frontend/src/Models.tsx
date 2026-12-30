import { useEffect, useState, useRef } from "react";
import { api, type Profile } from "./api";

type Inventory = {
	profiles: Profile[];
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
				if (stopped) return;
				setInventory(data);
				setPending(false);
				if (data.job?.active) timer = window.setTimeout(read, 1200);
			} catch {
				if (!stopped) {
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

	async function change(p: Profile, stop?: string) {
		const remove = p.status === "installed";
		setPending(true);
		setError("");
		try {
			await api(
				"/models",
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
			reload((v) => v + 1);
		}
	}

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
					One download, removal or benchmark at a time. Downloads continue if
					you leave this page. After installation, select the model in{" "}
					<a href="#workbench">Workbench</a>.
				</p>
				{inventory?.profiles.some((p) => p.status === "fake") && (
					<strong>
						Fake provider: simulated choices only. Model management is disabled.
					</strong>
				)}
				{inventory?.profiles.some((p) => p.status === "unknown") && (
					<strong>
						Some models could not be verified. Check the Ollama service and
						refresh.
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
				{error && <p role="alert">{error}</p>}
			</div>
			<div className="model-list">
				{inventory?.profiles.map((p) => {
					const installed = p.status === "installed";
					const action = installed ? "Remove" : "Download";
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
							{progress?.id !== p.id &&
								(installed || p.status === "missing") && (
									<button
										type="button"
										className={installed ? "secondary" : "primary"}
										aria-label={action + " " + p.label}
										disabled={pending || job?.active}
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
									: "Remove"}{" "}
							{chosen.profile.label}
							{stale ? "" : "?"}
						</h2>
						<p id="remove-copy" aria-live="polite">
							{stale ? (
								!inventory ? (
									"Download status unavailable. No cancellation was sent. Close and refresh to check the transfer."
								) : installed ? (
									"This model is installed. No cancellation was sent."
								) : (
									"This transfer can no longer be canceled. Check its latest status in Models."
								)
							) : stopping ? (
								"This stops the transfer. Ollama may keep partial files and reuse them when you retry. Abandoned downloads can take up disk space."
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
									document
										.getElementById("profile-" + chosen.profile.id)
										?.focus();
									void change(chosen.profile, chosen.operation);
								}}
							>
								{stopping ? "Confirm cancellation" : "Confirm removal"}
							</button>
						)}
					</div>
				)}
			</dialog>
		</section>
	);
}
