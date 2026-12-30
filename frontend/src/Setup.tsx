import { type Ref, useEffect, useState } from "react";
import { Play, Shuffle } from "lucide-react";
import { api, type Catalog, type Incident } from "./api";
import {
	armLabel,
	clearMissing,
	usable,
	type Preview,
	type Setup,
} from "./experiment";
import { services } from "./Guide";
import { CustomCase, customError, customPreview } from "./CustomCase";

export function Evidence({ incident }: { incident: Incident }) {
	return (
		<dl className="clues">
			{incident.observations.map((o) => (
				<div key={o.id}>
					<dt>{o.kind}</dt>
					<dd>
						{o.text}{" "}
						{o.kind === "metric" && (
							<strong>
								{o.name} · {o.value} {o.unit}
							</strong>
						)}
					</dd>
				</div>
			))}
		</dl>
	);
}

export function Configure({
	headingRef,
	catalog,
	setup,
	set,
	start,
	blocked,
	modelNotice,
	revision,
}: {
	headingRef?: Ref<HTMLHeadingElement>;
	catalog: Catalog;
	setup: Setup;
	set: (next: Setup) => void;
	start: () => void;
	blocked: boolean;
	modelNotice?: string;
	revision: number;
}) {
	const { scenario, suite, seed, models, retrieval, legacy } = setup;
	const [filter, search] = useState("");
	const category = setup.suite_id
		? (catalog.case_suites.find((s) => s.id === setup.suite_id) ?? {
				id: setup.suite_id,
				version: setup.prompt_version,
				imported: true,
				instruction: "",
				cases: [],
			})
		: catalog.case_suites[0];
	const missing = !category.cases.length;
	const direct = !!category.version;
	const options = category.cases.map((c) => {
		const story = catalog.templates?.find(
			(t) => t.scenario === c.scenario && t.variant === c.seed % 5,
		);
		return {
			...c,
			label: category.imported
				? c.title + " / " + c.id
				: (c.title ?? c.id + " / " + story?.ticket),
		};
	});
	const matches = options.filter((o) =>
		o.label.toLowerCase().includes(filter.toLowerCase().trim()),
	);
	const cases =
		suite === "custom"
			? (setup.cases ?? []).map((c) => ({
					...c,
					scenario: options.find((o) => o.id === c.id)?.scenario ?? "",
				}))
			: (suite === "single"
					? [{ scenario, seed }]
					: (catalog.suites?.[suite] ?? [])
				).map((c) => ({ ...c, id: c.scenario + "-" + (c.seed % 5) }));
	const input = setup.custom_input;
	const invalid = input
		? !!customError(input)
		: cases.some(
				(c) =>
					!c.scenario ||
					c.seed < 0 ||
					c.seed % 5 !== (options.find((o) => o.id === c.id)?.seed ?? -1) % 5,
			);
	function choose(next: typeof cases) {
		set({
			...setup,
			custom_input: undefined,
			suite: "custom",
			suite_id: category.id,
			cases: next.map(({ id, seed }) => ({ id, seed })),
			scenario: next[0].scenario,
			seed: next[0].seed,
		});
	}
	function resize(n: number) {
		const remaining = options.filter((o) => !cases.some((c) => o.id === c.id));
		choose([...cases, ...remaining].slice(0, n));
	}
	function roll() {
		const pool = [...matches];
		choose(
			cases.map(
				() => pool.splice(Math.floor(Math.random() * pool.length), 1)[0],
			),
		);
	}
	const query = JSON.stringify(direct || invalid ? [] : cases);
	const [preview, save] = useState<{
		query: string;
		revision: number;
		data: Preview[];
	} | null>(null);
	const rows =
		preview?.query === query && preview.revision === revision
			? preview.data
			: null;
	useEffect(() => {
		let stale = false;
		const choices: { scenario: string; seed: number }[] = JSON.parse(query);
		Promise.all(
			choices.map((c) =>
				api<Preview>(
					"/preview?scenario=" +
						encodeURIComponent(c.scenario) +
						"&seed=" +
						c.seed,
				),
			),
		)
			.then((data) => {
				if (!stale) save({ query, revision, data });
			})
			.catch(() => {
				if (!stale) save({ query, revision, data: [] });
			});
		return () => {
			stale = true;
		};
	}, [query, revision]);
	const size =
		cases.length * (legacy?.length ?? models.length * retrieval.length);
	const over = size > catalog.max_trials;
	const visible = catalog.models.filter(usable);
	const unavailable = models.filter(
		(id) => !usable(catalog.models.find((p) => p.id === id)),
	);
	function toggle<T>(options: T[], selected: T[], item: T) {
		return [...new Set([...options, ...selected])].filter(
			(k) => selected.includes(k) !== (k === item),
		);
	}
	return (
		<section className="panel setup">
			<div className="stack">
				<h2 ref={headingRef} tabIndex={-1}>
					<span className="step-index">01</span> Pick the evidence
				</h2>
				<label>
					Benchmark category
					<select
						value={category.id}
						onChange={(e) => {
							const target = catalog.case_suites.find(
								(s) => s.id === e.target.value,
							);
							if (!target) return;
							const { id, scenario, seed } = target.cases[0];
							search("");
							set({
								...setup,
								suite: "custom",
								suite_id: target.id,
								custom_input: undefined,
								scenario,
								seed,
								cases: [{ id, seed }],
								legacy: undefined,
								retrieval: [true],
								prompt_version: target.version ?? "triage-v2",
							});
						}}
					>
						{missing && (
							<option value={category.id} disabled>
								Unavailable category
							</option>
						)}
						{catalog.case_suites.map((s) => (
							<option key={s.id} value={s.id}>
								{s.label}
								{s.imported && " (imported)"}
							</option>
						))}
					</select>
				</label>
				{missing && (
					<p role="alert">
						This category is no longer available. Choose another category to
						start a run.
					</p>
				)}
				{!category.imported &&
					category.id !== "grounded" &&
					category.id !== "extraction" && (
						<small>
							For a custom case, choose Structured data extraction or Grounded
							document Q&amp;A.
						</small>
					)}
				{(category.id === "grounded" || category.id === "extraction") && (
					<label>
						<input
							type="checkbox"
							checked={!!input}
							onChange={(e) => {
								search("");
								if (!e.target.checked) return choose([options[0]]);
								set({
									...setup,
									suite: "custom",
									suite_id: category.id,
									scenario: category.id,
									seed: 0,
									cases: [{ id: "custom", seed: 0 }],
									custom_input:
										category.id === "grounded"
											? { a: "", b: "", question: "" }
											: { note: "" },
								});
							}}
						/>
						Custom case
					</label>
				)}
				{missing ? null : input ? (
					<CustomCase
						input={input}
						change={(custom_input) => set({ ...setup, custom_input })}
					/>
				) : (
					<>
						<label>
							{direct ? "Case count" : "Incident count"}
							<select
								value={cases.length}
								onChange={(e) => resize(Number(e.target.value))}
							>
								{[1, 3, 5]
									.filter((n) => !category.imported || n <= options.length)
									.map((n) => (
										<option key={n}>{n}</option>
									))}
							</select>
						</label>
						<label>
							{direct ? "Filter cases" : "Filter incidents"}
							<input
								type="search"
								placeholder={direct ? "Case title" : "Service or ticket"}
								value={filter}
								onChange={(e) => search(e.target.value)}
							/>
						</label>
						<button
							type="button"
							className="secondary reroll"
							disabled={matches.length < cases.length}
							onClick={roll}
						>
							<Shuffle aria-hidden="true" /> Randomize / reroll
						</button>
						<small>
							{matches.length} matches. Filters limit alternatives and random
							draws. Current picks stay selected until changed. Increasing count
							fills the next available cases.
						</small>
						{cases.map((c, i) => {
							const current = options.find((o) => o.id === c.id);
							return (
								<div className="stack" key={c.id}>
									<label>
										{direct ? "Case" : "Incident"} {i + 1}
										<select
											title={current?.label}
											value={c.id}
											onChange={(e) => {
												const next = options.find(
													(o) => o.id === e.target.value,
												);
												if (next)
													choose(cases.map((x) => (x === c ? next : x)));
											}}
										>
											{options
												.filter(
													(o) =>
														o.id === c.id ||
														(matches.includes(o) &&
															!cases.some((x) => x.id === o.id)),
												)
												.map((o) => (
													<option value={o.id} key={o.id}>
														{o.label}
													</option>
												))}
										</select>
									</label>
									{!direct && (
										<>
											<small>
												{services[c.scenario]} ({current?.split})
											</small>
											<details>
												<summary>
													Reproduce / seed {c.seed < 0 ? "required" : c.seed}
												</summary>
												<label>
													{cases.length === 1 ? "Seed" : "Seed " + (i + 1)}
													<input
														type="number"
														min={0}
														max={2147483647}
														value={c.seed < 0 ? "" : c.seed}
														onChange={(e) => {
															const n = e.target.valueAsNumber;
															const valid =
																Number.isInteger(n) &&
																n >= 0 &&
																n <= 2147483647;
															choose(
																cases.map((x) =>
																	x === c ? { ...x, seed: valid ? n : -1 } : x,
																),
															);
														}}
													/>
												</label>
												<small>
													Keep the same variant by adding multiples of five.
													Other seeds require changing the incident first.
												</small>
											</details>
										</>
									)}
								</div>
							);
						})}
						<small>
							Reusing seen labels is exploratory.{" "}
							{direct
								? "These are fixed synthetic examples."
								: "Original split labels refer to the story."}
						</small>
					</>
				)}
			</div>
			<div className="stack">
				<h2>
					<span className="step-index">02</span> Inspect the input
				</h2>
				{category.instruction && (
					<div>
						<strong>Shared instruction</strong>
						<pre>{category.instruction}</pre>
					</div>
				)}
				{missing ? null : input ? (
					<>
						<strong>Custom case · one shared input</strong>
						<pre>
							{customPreview(input) || "Enter your sample to preview it here."}
						</pre>
						<small>
							{input.expected
								? "Expected values are reserved for scoring and stay out of the prompt."
								: "Ungraded · excluded from accuracy."}
						</small>
					</>
				) : direct ? (
					cases.map((c) => {
						const item = options.find((o) => o.id === c.id);
						return (
							<div key={c.id}>
								<strong>{item?.title}</strong>
								<pre>{item?.input}</pre>
							</div>
						);
					})
				) : invalid ? (
					<p role="alert">
						Enter a seed from 0 to 2147483647 matching the variant (seed modulo
						five).
					</p>
				) : !rows ? (
					<p role="status">Loading evidence…</p>
				) : !rows.length ? (
					<p role="alert">Preview unavailable. Try Refresh.</p>
				) : (
					rows.map(({ incident, library }, i) => (
						<div key={cases[i].id}>
							<h4>
								{cases[i].scenario} · seed {cases[i].seed}
							</h4>
							<Evidence incident={incident} />
							<details>
								<summary>Runbook library ({library.length})</summary>
								<p>
									A runbook is a troubleshooting guide. Search selects relevant
									sections by word overlap. Inspect the saved result to see
									which sections were sent.
								</p>
								{!library.length && (
									<p>
										No guide here. Guided analysis can abstain before inference.
									</p>
								)}
								{library.map((c) => (
									<div key={c.id}>
										<strong>{c.heading}</strong>
										<p>{c.text}</p>
										<small>
											{c.id} · revision {c.revision}
										</small>
									</div>
								))}
							</details>
						</div>
					))
				)}
			</div>
			<div className="stack">
				<h2>
					<span className="step-index">03</span> Choose trials
				</h2>
				{missing ? null : direct ? (
					<p>
						{category.version} ·{" "}
						{category.imported
							? "Only the instruction and case input are shared as benchmark content. The answer string must match exactly, including whitespace. Expected answers stay out of the prompt."
							: category.id === "grounded"
								? "Copy whole words including units, counted nouns and essential modifiers. Cite A or B. If neither document answers the question, both fields must be null."
								: category.id !== "extraction"
									? "Return one JSON field named answer. Its string must match exactly, including case and punctuation."
									: "Extract item, current quantity and urgency. Missing values must be null. All three fields must match."}{" "}
						Each model receives the same input.
					</p>
				) : (
					<>
						<p>
							Each choice sees the same incident. Runbooks add guidance before
							the model answers.
						</p>
						<label>
							Prompt version
							<select
								aria-describedby="prompt-help"
								value={setup.prompt_version}
								onChange={(e) =>
									set({
										...setup,
										prompt_version: e.target.value as Setup["prompt_version"],
									})
								}
							>
								<option value="triage-v2">triage-v2 (original)</option>
								<option value="triage-v3">triage-v3 (experimental)</option>
								<option value="triage-v4">
									triage-v4 (impact labels hidden)
								</option>
							</select>
						</label>
						<small id="prompt-help">
							One version applies to every trial. Classification requires ticket
							citations for known fields. V3 and V4 explicitly ask for a cited
							recommendation whenever the model answers.
							{setup.prompt_version === "triage-v4" && (
								<>
									{" "}
									The preview shows the original ticket. V4 removes the opening
									impact label before inference. The service tag alone does not
									prove impact. Fake mode only looks for delays.
								</>
							)}
							{setup.prompt_version === "triage-v3" && (
								<>
									{" "}
									The request keeps the triage-v2 prefix and adds the
									clarification at the end. The saved version label identifies
									v3.
								</>
							)}
						</small>
					</>
				)}
				<fieldset>
					<legend>Local models</legend>
					{!visible.length && (
						<div className="empty-models">
							<div aria-hidden="true">
								<img src="/magpie.svg" width="65" height="60" alt="" />
								<strong>?</strong>
							</div>
							<strong>
								{catalog.models.some((p) => p.status === "unknown")
									? "No models could be verified. Check Ollama."
									: catalog.models.some((p) => p.registered)
										? "No usable models. Check your local registrations."
										: "You have no downloaded models yet."}
							</strong>
							<a href="#models">Go to Models to get started</a>
						</div>
					)}
					{visible.map((p) => (
						<label key={p.id}>
							<input
								type="checkbox"
								aria-label={p.label}
								aria-describedby={`status-${p.id}`}
								checked={models.includes(p.id)}
								onChange={() =>
									set({
										...setup,
										legacy: undefined,
										models: toggle(
											catalog.models.map((m) => m.id),
											models,
											p.id,
										),
									})
								}
							/>
							<span>
								{p.label}
								<small id={`status-${p.id}`}>
									{p.status}
									{p.registered && " / registered locally"}
									{!p.registered && p.download && ` / ~${p.download}`}
									{p.think === "low" && " / low reasoning"}
									{p.placement && <span> {p.placement}</span>}
								</small>
							</span>
						</label>
					))}
					{visible.length > 0 && visible[0].status !== "fake" && (
						<a href="#models">
							{visible.length < catalog.models.length
								? "Download more models"
								: "Manage models"}
						</a>
					)}
				</fieldset>
				{visible.length > 0 && (
					<details>
						<summary>Model details and licenses</summary>
						<p>
							Starting a run never downloads weights. Installed means the tag is
							present. Only a matching digest can show a reference test.
							Reasoning tokens count against the same output cap.
						</p>
						{visible.map((p) => (
							<div key={p.id}>
								<strong>{p.label}</strong>
								<p>
									{p.tag} / {p.size} / {p.quantization}
								</p>
								<p>
									{p.status === "fake"
										? "Local inventory unchecked in simulation."
										: p.runtime}
								</p>
								<small>
									{p.license} / {p.registered ? p.policy : p.source}
								</small>
								{p.digest && <small>Installed digest: {p.digest}</small>}
							</div>
						))}
					</details>
				)}
				{!direct && (
					<>
						<fieldset>
							<legend>Runbook access</legend>
							{[true, false].map((mode) => (
								<label key={String(mode)}>
									<input
										type="checkbox"
										checked={retrieval.includes(mode)}
										onChange={() =>
											set({
												...setup,
												legacy: undefined,
												retrieval: toggle([true, false], retrieval, mode),
											})
										}
									/>
									{mode ? "With runbooks" : "Without runbooks"}
								</label>
							))}
						</fieldset>
						{legacy ? (
							<div className="reference">
								<strong>Copied legacy pairs</strong>
								{legacy.map((a) => (
									<p key={a}>{armLabel(a, catalog.models)}</p>
								))}
								Only these pairs will run. Changing any checkbox switches to all
								selected combinations.
							</div>
						) : (
							<small>
								Tick both to compare the same observations with and without
								guidance.
							</small>
						)}
						{retrieval.includes(false) && (
							<small>
								Without runbooks is diagnostic only. Suggestions cannot be
								verified against a guide.
							</small>
						)}
					</>
				)}
				{unavailable.length > 0 && (
					<div role="alert" className="stack">
						<p>
							Missing selection:{" "}
							{unavailable
								.map(
									(id) =>
										catalog.models.find((p) => p.id === id)?.label ??
										setup.savedLabels?.[id] ??
										id,
								)
								.join(", ")}
							. Check <a href="#models">Models</a> or explicitly clear missing
							choices.
							{unavailable.some((id) => id.startsWith("local-")) &&
								" Changed or unregistered profiles cannot be replaced automatically. Select any new registration separately."}
						</p>
						<button
							className="secondary"
							type="button"
							onClick={() => set(clearMissing(setup, unavailable))}
						>
							Clear unavailable selections
						</button>
					</div>
				)}
				<div role="status">
					<strong>
						{size} {size === 1 ? "trial" : "trials"} / {catalog.max_trials}{" "}
						maximum
					</strong>
					{over ? (
						<p className="danger">Reduce models, modes or cases to start.</p>
					) : !size ? (
						<p>
							{direct
								? "Select at least one model."
								: "Select at least one model and one runbook setting."}
						</p>
					) : null}
				</div>
				{modelNotice && (
					<p role="status">
						{modelNotice} <a href="#models">Models</a>
					</p>
				)}
				{catalog.model === "fake" && (
					<strong>Fake provider · rules only, no model inference.</strong>
				)}
				<button
					type="button"
					className="primary"
					disabled={
						missing ||
						invalid ||
						blocked ||
						!!modelNotice ||
						over ||
						!!unavailable.length ||
						!size ||
						(!direct && !rows?.length)
					}
					onClick={start}
				>
					<Play />
					Start run
				</button>
				<small>
					Trials run one at a time and save as a new run. No actions are
					executed.
				</small>
			</div>
		</section>
	);
}
