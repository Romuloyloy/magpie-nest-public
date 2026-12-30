import type { Inventory } from "./Models";
import { useEffect, useRef, useState } from "react";
import { ApiError, api, type Catalog, type Profile, timestamp } from "./api";
import {
	active,
	type Entry,
	armLabel,
	copySetup,
	diagnostic,
	request,
	type Run,
	runPath,
	type Setup,
	suites,
	type Trial,
	type Gold,
} from "./experiment";
import { Inspect } from "./Inspect";
import { Expected, Manage } from "./Records";
import { Configure, Evidence } from "./Setup";
import "./studio.css";

function Differences({
	data,
	reference,
}: {
	data: Record<string, unknown>;
	reference: Record<string, unknown>;
}) {
	const keys = [
		...new Set([...Object.keys(reference), ...Object.keys(data)]),
	].sort();
	const changed = keys.filter(
		(k) =>
			!Object.hasOwn(reference, k) ||
			!Object.hasOwn(data, k) ||
			reference[k] !== data[k],
	);
	const hidden = keys.length - changed.length;
	const value = (fields: Record<string, unknown>, key: string) =>
		Object.hasOwn(fields, key) ? JSON.stringify(fields[key]) : "Missing";
	return (
		<div className="output-fields">
			{changed.length ? (
				<dl>
					{changed.map((k) => (
						<div key={k}>
							<dt>{k}</dt>
							<dd>
								<strong>Actual {value(data, k)}</strong>
								<small>Expected {value(reference, k)}</small>
							</dd>
						</div>
					))}
				</dl>
			) : (
				<strong>All compared fields match</strong>
			)}
			{hidden > 0 && (
				<small>
					{hidden} matching {hidden === 1 ? "field" : "fields"} hidden
				</small>
			)}
			<details>
				<summary>All compared fields</summary>
				<pre>
					{JSON.stringify({ actual: data, expected: reference }, null, 2)}
				</pre>
			</details>
		</div>
	);
}

function Fields({
	data,
	reference,
}: {
	data: Record<string, unknown>;
	reference?: Record<string, unknown> | null;
}) {
	return (
		<div className="output-fields">
			<dl>
				{Object.keys(data)
					.sort()
					.map((key) => {
						const differs =
							reference &&
							Object.hasOwn(reference, key) &&
							reference[key] !== data[key];
						return (
							<div key={key}>
								<dt>{key}</dt>
								<dd>
									{String(data[key])}
									{differs && <small>Expected {String(reference[key])}</small>}
								</dd>
							</div>
						);
					})}
			</dl>
			<details>
				<summary>View JSON</summary>
				<pre>{JSON.stringify(data, null, 2)}</pre>
			</details>
		</div>
	);
}

function Coverage({ coverage: c }: Pick<Trial, "coverage">) {
	if (!c) return <small>Runbook coverage unknown · no saved measurement</small>;
	return (
		<small>
			<strong>Runbook coverage</strong> ·{" "}
			{c.state === "scored" ? (
				<>
					{c.matched.length}/{c.total} relevant sections sent · Matched{" "}
					{c.matched.join(", ") || "none"} · Missed{" "}
					{c.missed.join(", ") || "none"}. Measures request contents only,
					independent of citation validity and answer correctness.
				</>
			) : (
				<>
					{
						{
							disabled: "Runbooks disabled",
							guard: "Preflight guard skipped inference",
							missing: "No sections retrieved · guard skipped inference",
							fake: "Fake provider",
							unconfirmed: "Request evidence unconfirmed",
							ungraded: "Ungraded",
						}[c.state]
					}
					{c.label !== "supported" &&
						" · " +
							{
								ambiguous: "Ambiguous evidence",
								no_relevant: "No relevant section exists",
								unlabelled: "No reference label",
							}[c.label]}
				</>
			)}{" "}
			· {c.version}
		</small>
	);
}

export function Actual({
	trial,
	profiles = [],
	differences = false,
}: {
	trial: Trial;
	profiles?: Profile[];
	differences?: boolean;
}) {
	const { incident, arm, status, grade, elapsed_ms, model } = trial;
	const report =
		trial.report && !("output" in trial.report) ? trial.report : null;
	const task = trial.report && "output" in trial.report ? trial.report : null;
	const d = trial.diagnostic;
	const mode = trial.report?.inspection?.mode;
	const t = trial.trace;
	const options = (
		(trial.report?.inspection?.payload ?? d?.payload) as
			| { options?: { num_ctx?: number; num_predict?: number } }
			| undefined
	)?.options;
	const cap = t?.num_predict ?? options?.num_predict;
	const sections =
		t?.sections ??
		(mode === "ollama" && report?.inspection?.payload
			? report.sources.filter((s) => s.kind === "runbook").map((s) => s.id)
			: undefined);
	function cites(ids: string[]) {
		return ids.map((id) => {
			const source = report?.sources.find((s) => s.id === id);
			return source ? (
				<details key={id}>
					<summary>Source · {source.reference}</summary>
					{source.excerpt}
					<small>{source.revision}</small>
				</details>
			) : null;
		});
	}
	return (
		<section className="panel actual stack">
			<div className="between">
				<h3>{armLabel(arm, profiles)}</h3>
				<strong
					data-verdict={mode === "guard" ? "guard" : (grade?.verdict ?? status)}
					className={
						"badge " +
						(mode === "guard" || grade?.verdict === "ungraded"
							? "unknown"
							: grade?.verdict === "pass"
								? "low"
								: grade
									? "high"
									: "unknown")
					}
				>
					{mode === "guard"
						? "Preflight guard"
						: status === "done"
							? (grade?.verdict ?? status)
							: status}
				</strong>
			</div>
			<small>
				{model} ·{" "}
				{mode === "guard"
					? "Guard · no inference"
					: mode === "fake" || model === "fake"
						? "Fake · rules only"
						: mode === "ollama"
							? "Ollama"
							: d
								? {
										none: "No request attempted",
										attempted: "Attempted, send unconfirmed",
										sent: "Sent, response unconfirmed",
										response: "HTTP response received",
									}[d.call]
								: "Call details unavailable"}{" "}
				{elapsed_ms !== null && ` · ${(elapsed_ms / 1000).toFixed(2)} s`}
			</small>
			<small>
				{trial.report?.inspection?.payload || d?.payload
					? "Request prompt"
					: "Prompt setting"}{" "}
				{trial.prompt_version ?? "unknown"}
			</small>
			{diagnostic(arm) && (
				<strong>Diagnostic only · no verified guidance</strong>
			)}
			{mode === "guard" ? (
				<p>
					Application preflight skipped inference. The grade reflects the guard
					decision. No model answer was assessed.
				</p>
			) : (
				grade && <p>{grade.reason}</p>
			)}
			{"observations" in incident &&
				["done", "invalid", "timeout"].includes(status) && (
					<Coverage coverage={trial.coverage} />
				)}
			{t?.done_reason === "length" && (
				<strong>
					{cap && t.eval_count === cap
						? "Generation stopped at the configured output cap."
						: "Generation stopped for length. The exact limit is unknown."}
				</strong>
			)}
			{status === "invalid" && (
				<small>Invalid alone does not establish context overflow.</small>
			)}
			{task && (
				<>
					<h4>Actual output {task.output.answer === null && "(abstained)"}</h4>
					{differences && trial.expected ? (
						<Differences data={task.output} reference={trial.expected} />
					) : (
						<>
							{differences && (
								<small>No expected output. Showing all fields.</small>
							)}
							<Fields data={task.output} reference={trial.expected} />
						</>
					)}
					{task.inspection.payload && (
						<details>
							<summary>Request payload</summary>
							<pre>{JSON.stringify(task.inspection.payload, null, 2)}</pre>
						</details>
					)}
				</>
			)}
			{(trial.report || status === "invalid" || status === "timeout") && (
				<small>
					{"observations" in incident && (
						<>
							Runbook sections sent:{" "}
							{sections
								? [sections.length, ...sections].join(" / ")
								: "unknown"}
							{t?.trimmed ? " (removed before sending: " + t.trimmed + ")" : ""}
							<br />
						</>
					)}
					Prompt tokens (prompt_eval_count): {t?.prompt_eval_count ?? "unknown"}{" "}
					· Output tokens (eval_count): {t?.eval_count ?? "unknown"}
					<br />
					Context (num_ctx): {t?.num_ctx ?? options?.num_ctx ?? "unknown"} ·
					Output cap (num_predict): {cap ?? "unknown"} · done_reason:{" "}
					{t?.done_reason ?? "unknown"}
				</small>
			)}
			{report && (
				<>
					<h4>Actual · {report.status}</h4>
					{differences && trial.expected ? (
						<Differences
							data={{
								service: report.affected_service,
								severity: report.severity,
								status: report.status,
							}}
							reference={{
								service: trial.expected.service,
								severity: trial.expected.severity,
								status: trial.expected.abstain ? "abstained" : "answered",
							}}
						/>
					) : (
						<p>
							{report.affected_service} · {report.severity}
						</p>
					)}
					{cites(report.classification_sources)}
					{report.reason && <p>{report.reason}</p>}
					{report.diagnosis && (
						<>
							<h4>Diagnosis</h4>
							<p>{report.diagnosis.text}</p>
							{cites(report.diagnosis.citations)}
						</>
					)}
					{report.recommendation && (
						<>
							<h4>
								{diagnostic(arm)
									? "Unverified suggestion"
									: "Check after validation"}
							</h4>
							<p>{report.recommendation.text}</p>
							{cites(report.recommendation.citations)}
							{!diagnostic(arm) &&
								typeof trial.expected?.chunk_id === "string" &&
								trial.expected.chunk_id && (
									<small>
										Reference section {trial.expected.chunk_id}{" "}
										{report.recommendation.citations.includes(
											trial.expected.chunk_id,
										)
											? "cited"
											: "not cited"}
										. This does not affect the classification score.
									</small>
								)}
						</>
					)}
				</>
			)}
			{!report &&
				(d ? (
					<>
						<strong>
							{d.stage} / {d.code}
						</strong>
						<p>{d.rule}</p>
						<p>No report accepted. Factual correctness was not assessed.</p>
						{d.preview != null ? (
							<>
								<h4>
									Untrusted response preview {d.redacted && "(redacted)"}{" "}
									{d.truncated && "(truncated)"}
								</h4>
								<pre>{d.preview}</pre>
							</>
						) : (
							<p>
								{d.redacted
									? "Response withheld by the privacy filter."
									: "No response preview available."}
							</p>
						)}
						{d.payload && (
							<details>
								<summary>Request payload</summary>
								<pre>{JSON.stringify(d.payload, null, 2)}</pre>
							</details>
						)}
					</>
				) : (
					(status === "invalid" || status === "timeout") && (
						<p>
							Historical trial. Response and failure details were not retained.
						</p>
					)
				))}
			{report && "observations" in incident && (
				<Inspect
					diagnostic={diagnostic(arm)}
					incident={incident}
					report={report}
				/>
			)}
		</section>
	);
}

function Comparison({ run, catalog }: { run: Run; catalog: Catalog }) {
	const [differences, toggle] = useState(false);
	const profiles = [...(run.profiles ?? []), ...catalog.models];
	const cases = new Map(run.trials.map((t) => [t.incident.id, t]));
	return (
		<>
			<p>
				Success counts passes over planned trials with an expected output,
				including unfinished trials. Coverage shows how many have an expected
				output. This measures rule checks only. System totals include
				application guards and fake responses. Only accepted model answers count
				under Ollama.{" "}
				{run.arms[0]?.endsWith("-direct") ? (
					"Pass requires an exact match on every expected field. Invalid responses are counted separately from accepted ungraded outputs."
				) : (
					<>
						Pass checks service, severity and whether to abstain. Judge the
						diagnosis and check yourself. A citation can point to the wrong
						evidence.
					</>
				)}
			</p>
			<small>
				Swipe sideways or focus the comparison and use the left and right arrow
				keys to see more columns.
			</small>
			<section
				className="scroll"
				// biome-ignore lint/a11y/noNoninteractiveTabindex: arrow keys scroll the wide table.
				tabIndex={0}
				aria-label="Scrollable model comparison"
			>
				<table>
					<caption>System results · abstentions can also pass or fail</caption>
					<thead>
						<tr>
							{[
								"Trial",
								"Success",
								"Coverage",
								"Ungraded",
								"Total",
								"Ollama",
								"Guard",
								"Fake",
								"Pass",
								"Ollama passes",
								"Guard passes",
								"Fake passes",
								"Fail",
								"Invalid",
								"Timeout",
								"Cancelled",
								"Abstained",
							].map((label) => (
								<th scope="col" key={label}>
									{label}
								</th>
							))}
						</tr>
					</thead>
					<tbody>
						{run.arms.map((a) => {
							const m = run.metrics[a];
							const eligible = m?.eligible ?? m?.total;
							return (
								m && (
									<tr key={a}>
										<th scope="row">{armLabel(a, profiles)}</th>
										<td>
											{eligible
												? Math.round((100 * m.pass) / eligible) +
													"% (" +
													m.pass +
													"/" +
													eligible +
													")"
												: "No score"}
										</td>
										<td>
											{eligible}/{m.total}
										</td>
										<td>{m.ungraded ?? 0}</td>
										<td>{m.total}</td>
										<td>{m.ollama}</td>
										<td>{m.guard}</td>
										<td>{m.fake}</td>
										<td>{m.pass}</td>
										{["ollama", "guard", "fake"].map((mode) => (
											<td key={mode}>
												{
													run.trials.filter(
														(t) =>
															t.arm === a &&
															t.grade?.verdict === "pass" &&
															t.report?.inspection?.mode === mode,
													).length
												}
											</td>
										))}
										<td>{m.fail}</td>
										<td>{m.invalid}</td>
										<td>{m.timeout}</td>
										<td>{m.cancelled}</td>
										<td>{m.abstain}</td>
									</tr>
								)
							);
						})}
					</tbody>
				</table>
			</section>
			<div className="between">
				<button
					type="button"
					className={differences ? undefined : "secondary"}
					aria-pressed={differences}
					onClick={() => toggle(!differences)}
				>
					Show differences
				</button>
				<small>
					{differences
						? "Comparing each result with its expected fields. Matching values are collapsed."
						: "Full results shown."}
				</small>
			</div>
			{[...cases.values()].map(({ incident, expected }) => (
				<article className="stack result-case" key={incident.id}>
					{"input" in incident ? (
						<>
							<h2>{incident.title}</h2>
							{run.imported_category && <small>{incident.id}</small>}
							<h4>Shared input</h4>
							<pre>{incident.input}</pre>
							<h4>Expected output</h4>
							{expected === null ? (
								<p>Ungraded · No expected output provided.</p>
							) : (
								<Fields data={expected} />
							)}
						</>
					) : (
						<>
							<h2>
								{(expected as Gold).scenario} ·{" "}
								{incident.observations.find((o) => o.kind === "ticket")?.text}
							</h2>
							<details>
								<summary>Shared evidence · {incident.id}</summary>
								<Evidence incident={incident} />
							</details>
							<Expected gold={expected as Gold} />
						</>
					)}
					{(differences && "observations" in incident
						? [false, true]
						: [null]
					).map((plain) => {
						const trials = run.trials.filter(
							(t) =>
								t.incident.id === incident.id &&
								(plain === null || diagnostic(t.arm) === plain),
						);
						return trials.length ? (
							<div key={String(plain)} className="stack">
								{plain !== null && (
									<h3>
										{plain ? "Without runbooks (diagnostic)" : "With runbooks"}
									</h3>
								)}
								<div className="answers">
									{trials.map((t) => (
										<Actual
											key={t.arm}
											trial={t}
											profiles={profiles}
											differences={differences}
										/>
									))}
								</div>
							</div>
						) : null;
					})}
				</article>
			))}
		</>
	);
}

const label = (row: Entry) =>
	row.title ||
	row.imported_category?.name ||
	(row.cases?.[0]?.id === "custom"
		? "Custom case / " + row.suite_id
		: row.suite === "single"
			? `${row.scenario} · seed ${row.seed}`
			: row.cases
				? row.cases.map((c) => c.id).join(", ")
				: suites[row.suite]);
function useModelStatus(fake: boolean, revision: number) {
	const [data, setData] = useState<Inventory & { revision: number }>();
	const [failed, fail] = useState(false);
	useEffect(() => {
		if (fake) return;
		let stale = false;
		let pending = false;
		let timer: number;
		async function read() {
			if (pending) return;
			pending = true;
			window.clearTimeout(timer);
			try {
				const next = await api<Inventory>("/models");
				if (stale) return;
				fail(false);
				setData({ ...next, revision });
				if (next.refresh || next.job?.active || next.queue.length)
					timer = window.setTimeout(read, next.refresh ? 300 : 1200);
			} catch {
				if (!stale) {
					fail(true);
					timer = window.setTimeout(read, 5000);
				}
			} finally {
				pending = false;
			}
		}
		void read();
		window.addEventListener("focus", read);
		return () => {
			stale = true;
			window.removeEventListener("focus", read);
			window.clearTimeout(timer);
		};
	}, [fake, revision]);
	if (fake) return {};
	if (failed) return { reason: "Model status unavailable. Retrying…" };
	if (data?.revision !== revision || data.refresh)
		return { reason: "Checking model availability…" };
	return {
		models: data.profiles,
		reason:
			data.job?.active || data.queue.length
				? "Wait for model changes and queued downloads to finish before starting a run."
				: undefined,
	};
}

export function Workbench({
	catalog,
	revision,
}: {
	catalog: Catalog;
	revision: number;
}) {
	const status = useModelStatus(catalog.model === "fake", revision);
	const { scenario, seed, id } = catalog.case_suites[0].cases[0];
	const [setup, set] = useState<Setup>({
		scenario,
		seed,
		suite: "custom",
		suite_id: catalog.case_suites[0].id,
		cases: [{ id, seed }],
		models: catalog.models
			.filter(
				(p) =>
					p.id === catalog.default_model &&
					["installed", "fake"].includes(p.status),
			)
			.map((p) => p.id),
		retrieval: [true],
		prompt_version: "triage-v2",
	});
	const [history, list] = useState<Entry[]>([]);
	const [run, show] = useState<Run>();
	const currentVersion = catalog.case_suites.find(
		(s) => s.id === run?.suite_id,
	)?.version;
	const missingCategory =
		run?.suite_id?.startsWith("import-") && !currentVersion;
	const [selected, select] = useState("");
	const [busy, wait] = useState(true);
	const [error, warn] = useState("");
	const [offline, setOffline] = useState(false);
	const [version, reload] = useState(0);
	const [writing, lock] = useState(false);
	const results = useRef<HTMLDivElement>(null);
	const setupHeading = useRef<HTMLHeadingElement>(null);
	const [notice, announce] = useState("");
	const running = history.find(active);
	// biome-ignore lint/correctness/useExhaustiveDependencies: Refresh and record mutations invalidate the saved snapshot.
	useEffect(() => {
		if (writing) return;
		let stale = false;
		let timer: number;
		async function load() {
			try {
				const { items } = await api<{ items: Entry[] }>("/runs");
				if (stale) return;
				const current = items.find((i) => i.id === selected) ?? items[0];
				const detail = current
					? await api<Run>(runPath(current.id))
					: undefined;
				if (stale) return;
				setOffline(false);
				// The selected run may finish between the list and detail requests.
				const latest = items.map((item) =>
					detail && item.id === detail.id
						? { ...item, status: detail.status, done: detail.done }
						: item,
				);
				list(latest);
				show(detail);
				if (latest.some(active)) timer = window.setTimeout(load, 2000);
			} catch {
				if (!stale) setOffline(true);
			} finally {
				if (!stale) wait(false);
			}
		}
		wait(true);
		void load();
		return () => {
			stale = true;
			clearTimeout(timer);
		};
	}, [selected, revision, version, writing]);

	async function post(stop?: Entry) {
		lock(true);
		announce("");
		warn("");
		try {
			const row = await api<Entry>(
				stop ? `${runPath(stop.id)}/cancel` : "/runs",
				"POST",
				stop ? {} : request(setup),
			);
			select(row.id);
			results.current?.focus();
		} catch (e) {
			warn(
				e instanceof ApiError
					? e.message
					: "Request interrupted. Check history before trying again.",
			);
		} finally {
			lock(false);
		}
	}

	return (
		<div className="studio stack">
			<div>
				<Configure
					headingRef={setupHeading}
					catalog={
						status.models ? { ...catalog, models: status.models } : catalog
					}
					modelNotice={status.reason}
					setup={setup}
					set={set}
					start={() => post()}
					blocked={
						offline || busy || writing || !!running || !!(run && active(run))
					}
					revision={revision}
				/>
			</div>
			<section ref={results} tabIndex={-1} aria-label="Run history">
				{notice && <p role="status">{notice}</p>}
				{offline && (
					<p role="alert">
						Run history unavailable. Refresh to check progress.
					</p>
				)}
				{error && (
					<p role="alert" className="notice fault">
						{error}
					</p>
				)}
				<div className="between">
					<h2>
						Run history <span className="count">{history.length}</span>
					</h2>
					<p role="status">
						{offline
							? "Status unknown"
							: writing
								? "Sending request…"
								: busy
									? "Updating…"
									: running
										? `${running.status} · ${running.done} of ${running.total} finished`
										: "No active run"}
					</p>
					{running && (
						<button
							className="secondary"
							type="button"
							disabled={writing || running.status === "stopping"}
							onClick={() => post(running)}
						>
							Stop {label(running)} after current trial
						</button>
					)}
				</div>
			</section>
			{!offline && !history.length && !busy && (
				<p>
					No runs yet. Start above to compare the expected answer with each
					result. Evaluation shows the frozen benchmark.
				</p>
			)}
			{run && (
				<div className="history">
					<section className="panel inbox">
						<h3>Saved runs</h3>
						<div className="list">
							{history.map((row) => (
								<button
									type="button"
									key={row.id}
									disabled={writing}
									aria-pressed={row.id === run.id}
									onClick={() => {
										warn("");
										select(row.id);
										announce("");
									}}
								>
									<span>
										{label(row)}
										<small>
											{timestamp(row.created_at)} UTC · {row.status} /{" "}
											{row.prompt_version ?? "unknown"}
										</small>
										<small>
											{row.arms
												.map((a) =>
													armLabel(a, [
														...(row.profiles ?? []),
														...catalog.models,
													]),
												)
												.join(" / ")}
										</small>
									</span>
								</button>
							))}
						</div>
					</section>
					<div className="stack" key={run.id}>
						<div className="between">
							<h2>
								{label(run)} · {run.status}
							</h2>
							<button
								type="button"
								className="secondary"
								disabled={!!missingCategory}
								onClick={() => {
									set(copySetup(run, currentVersion));
									setupHeading.current?.focus({ preventScroll: true });
									setupHeading.current?.scrollIntoView?.({ block: "start" });
								}}
							>
								Copy setup to new run
								{currentVersion &&
									currentVersion !== run.prompt_version &&
									` using ${currentVersion}`}
							</button>
						</div>
						<small>
							{run.id} · {run.created_at} ·{" "}
							{run.imported_category?.name ??
								catalog.case_suites.find((s) => s.id === run.suite_id)?.label ??
								suites[run.suite]}{" "}
							· {run.done}/{run.total} finished / Prompt setting{" "}
							{run.prompt_version ?? "unknown"}
						</small>
						{missingCategory && (
							<p role="status">
								This imported category is unavailable. Saved results remain
								readable, but this setup cannot be copied.
							</p>
						)}
						{run.imported_category && (
							<details>
								<summary>Saved category and instruction</summary>
								<p>
									{run.imported_category.name} / {run.imported_category.version}{" "}
									/ {run.scorer_version}
								</p>
								<small>
									{run.imported_category.id} / Digest{" "}
									{run.imported_category.digest}
								</small>
								<pre>{run.imported_category.instruction}</pre>
							</details>
						)}
						{!active(run) && (
							<Manage
								kind="runs"
								displayName={label(run)}
								id={run.id}
								count={run.total}
								title={run.title}
								disabled={writing || busy}
								refresh={async (deleted) => {
									if (deleted) {
										select("");
										announce(`Deleted ${label(run)}.`);
										results.current?.focus();
									}
									reload((v) => v + 1);
								}}
							/>
						)}
						{!run.snapshot_version && (
							<small>Legacy run. Snapshot version unknown.</small>
						)}
						{run.profiles?.length ? (
							<details>
								<summary>Saved model profiles</summary>
								{run.snapshot_version && (
									<p>
										Snapshot v{run.snapshot_version} / Benchmark{" "}
										{run.benchmark_version}
										{" / "}Fixtures {run.fixture_version} / Scorer{" "}
										{run.scorer_version}
										<br />
										{run.retrieval_version
											? `Runbook trials: ${run.retrieval_version}, ${run.encoder}, top ${run.retrieval_top_k}`
											: "No runbook retrieval"}
									</p>
								)}
								{run.profiles.map((p) => (
									<p key={p.id}>
										{p.label} / {p.tag} / {p.quantization}
										<br />
										{p.think !== undefined && (
											<>
												Thinking request: {p.think === "low" ? "low" : "off"}
												<br />
											</>
										)}
										Digest at setup: {p.digest ?? "unavailable"}
										{p.registered && (
											<small>Registration policy: {p.policy}</small>
										)}
									</p>
								))}
							</details>
						) : (
							<small>Legacy run. Model profiles were not recorded.</small>
						)}
						<Comparison run={run} catalog={catalog} />
					</div>
				</div>
			)}
		</div>
	);
}
