import { useEffect, useState } from "react";
import { api, type Profile } from "./api";

type Inventory = {
	profiles: Profile[];
	job: { active: boolean; id: string; message: string } | null;
};

export function Models() {
	const [inventory, setInventory] = useState<Inventory>();
	const [error, setError] = useState("");
	const [pending, setPending] = useState(false);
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

	async function change(p: Profile) {
		const remove = p.status === "installed";
		if (
			remove &&
			!window.confirm(
				"Remove " +
					p.tag +
					" from the local Ollama volume? This affects every user of this volume. Saved results will remain.",
			)
		)
			return;
		setPending(true);
		setError("");
		try {
			await api(
				"/models",
				"POST",
				remove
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
	const active = inventory?.profiles.find((p) => p.id === job?.id);
	return (
		<section className="stack model-manager">
			<div className="panel stack">
				<h2>Local model storage</h2>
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
							job.message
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
								{p.experimental ? " / experimental" : ""}
							</span>
							<h3>{p.label}</h3>
							{job?.active && job.id === p.id && <strong>{job.message}</strong>}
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
							{(installed || p.status === "missing") && (
								<button
									type="button"
									className={installed ? "secondary" : "primary"}
									aria-label={action + " " + p.label}
									disabled={pending || job?.active}
									onClick={() => change(p)}
								>
									{action}
								</button>
							)}
						</article>
					);
				})}
			</div>
		</section>
	);
}
