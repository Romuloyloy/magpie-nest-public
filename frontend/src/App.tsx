import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUpFromLine,
  Workflow,
  ChevronRight,
  Moon,
  Sun,
  HardDrive,
  BookOpen,
  Folders,
  LoaderCircle,
  Play,
  RefreshCw,
} from "lucide-react";
import { api, ApiError, readIncident, timestamp } from "./api";
import type { Catalog, Detail, Incident, Report, Result, Summary } from "./api";
import { Models } from "./Models";
import { Cases } from "./Cases";
import { Library } from "./Library";
import { Pipeline } from "./Pipeline";
import { Workbench } from "./Workbench";
import { Manage, OriginalExpected } from "./Records";
import { Review } from "./Report";
import { Templates } from "./Inspect";
import { Guide, ScenarioHelp } from "./Guide";

function ThemeSwitch() {
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === "dark");
  function toggle() {
    const theme = dark ? "light" : "dark";
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute(
      "content", dark ? "#fafaf9" : "#151517",
    );
    try {
      localStorage.setItem("nest-theme", theme);
    } catch {
      // Keep the current selection when storage is unavailable.
    }
    setDark(!dark);
  }
  return (
    <button type="button" className="theme-switch" aria-label="Dark mode"
      aria-pressed={dark} title={dark ? "Use light mode" : "Use dark mode"} onClick={toggle}>
      {dark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
    </button>
  );
}

function Nest() {
  return <img src="/magpie.svg" alt="" className="nest" width="128" height="116" />;
}

function Evaluation({ rows }: { rows: Result[] }) {
  return (
    <section className="panel evaluation">
      <h2>Frozen benchmark / Historical comparison</h2>
      <p>
        These are saved offline trials, not live requests. Each configuration ran separately on the
        same held-out cases, one model at a time. Normal analysis uses only the active
        configuration. See the evaluation guide in docs/EVALUATION.md to rerun them.
      </p>
      <p>
        These are saved tests on fictional cases with one candidate service each. Development cases
        help refine the setup. Held-out cases test it afterward. Accuracy checks only service and
        severity. A correct score can still hide an unsupported diagnosis. Rejected means the output
        failed validation. An abstention is a valid decision to withhold an answer.
      </p>
      {!rows.length ? (
        <p>
          No evaluation runs saved. Run the local evaluation harness to compare models with and
          without runbook retrieval.
        </p>
      ) : (
        <section className="scroll" aria-label="Scrollable evaluation results"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard access to horizontally scrolling data.
          tabIndex={0}>
          <table>
            <caption>
              Local synthetic incidents · accuracy requires both correct severity and service
            </caption>
            <thead>
              <tr>
                <th>Model</th>
                <th>Split</th>
                <th>Runbooks</th>
                <th>Cases</th>
                <th>Accuracy</th>
                <th>Answers</th>
                <th>Rejected</th>
                <th>Median latency (s)</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.model + row.split + String(row.rag)}>
                  <td>{row.model}</td>
                  <td>{row.split === "heldout" ? "Held out" : "Development"}</td>
                  <td>{row.rag ? "With" : "Without"}</td>
                  <td>{row.cases}</td>
                  <td>
                    <meter min={0} max={1} value={row.accuracy} aria-label="Accuracy" />{" "}
                    {(100 * row.accuracy).toFixed(1)}%
                  </td>
                  <td>
                    {Math.round(row.coverage * row.cases)} / {row.cases}
                  </td>
                  <td>{row.errors}</td>
                  <td>{row.seconds.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            Answers exclude abstentions and rejected outputs. Latency includes all attempts. Runs
            without runbooks are offline controls and cannot supply a verified check.
          </p>
        </section>
      )}
    </section>
  );
}

const pathFor = (id: string) => `/incidents/${encodeURIComponent(id)}`;
const sorted = (reports: Report[]) =>
  [...reports].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));

const pages = {
  workbench: "Experiment workbench",
  models: "Models",
  cases: "Cases",
  library: "Library",
  pipeline: "Pipeline & Project",
  incidents: "Incident review",
  evaluation: "Evaluation",
};
type Page = keyof typeof pages;

function currentPage(): Page {
  const key = window.location.hash.slice(1);
  if (/^source-\d+$/.test(key)) return "incidents";
  return Object.hasOwn(pages, key) ? key as Page : "workbench";
}

export function App({ initialStudio = true } = {}) {
  const [page, setPage] = useState<Page>(() => initialStudio ? currentPage() : "incidents");
  const studio = page === "workbench";
  const evaluation = page === "evaluation";
  const archive = evaluation || page === "incidents";
  const heading = useRef<HTMLHeadingElement>(null);
  const [editingCases, setEditingCases] = useState(false);
  const [visited, setVisited] = useState(studio);
  const [revision, setRevision] = useState(0);
  const [modelRefresh, setModelRefresh] = useState(0);
  const [catalog, setCatalog] = useState<Catalog>();
  const [rows, setRows] = useState<Result[]>([]);
  const [items, setItems] = useState<Summary[]>([]);
  const [detail, setDetail] = useState<Detail>();
  const [reportId, setReportId] = useState<string>();
  const [scenario, setScenario] = useState("");
  const [seed, setSeed] = useState("0");
  const [busy, setBusy] = useState("Loading incidents");
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const importButton = useRef<HTMLButtonElement>(null);
  const actions = useRef<HTMLDivElement>(null);
  const workspace = useRef<HTMLDivElement>(null);
  const report = detail?.reports.find((r) => r.id === reportId) ?? detail?.reports.at(-1);

  async function open(id: string) {
    const next = await api<Detail>(pathFor(id));
    setDetail({ ...next, reports: sorted(next.reports) });
    setReportId(undefined);
  }

  async function syncList() {
    const { items } = await api<{ items: Summary[] }>("/incidents");
    setItems(items);
    return items;
  }

  async function run(label: string, action: () => Promise<void>, focus = false, onError?: () => void) {
    setBusy(label);
    setError("");
    try {
      await action();
      if (focus) workspace.current?.focus();
    } catch (e) {
      setError(
        e instanceof ApiError
          ? e.message
          : "Cannot reach the local API. Check the services and refresh.",
      );
      if (onError) requestAnimationFrame(onError);
      if (e instanceof ApiError && e.incident && e.incident !== detail?.incident.id) {
        await Promise.allSettled([syncList(), open(e.incident)]);
      }
    } finally {
      setBusy("");
    }
  }

  const catalogRequest = useRef(0);
  function refresh() {
    const request = ++catalogRequest.current;
    if (page === "models") {
      setError("");
      setBusy("");
      setModelRefresh(v => v + 1);
      return;
    }
    if (page === "pipeline") {
      setBusy("");
      setError("");
      return;
    }
    if (!archive) {
      if (studio) setVisited(true);
      return run("Loading " + pages[page], async () => {
        const data = await api<Catalog>("/catalog");
        if (request !== catalogRequest.current) return;
        setCatalog(data);
        if (studio) setRevision((v) => v + 1);
      });
    }
    const showEval = evaluation;
    return run(showEval ? "Loading evaluation" : "Loading incidents", async () => {
      if (showEval) {
        setRows((await api<{ rows: Result[] }>("/evaluation")).rows);
        return;
      }
      const data = await api<Catalog>("/catalog");
      if (request !== catalogRequest.current) return;
      setCatalog(data);
      if (!data.scenarios.includes(scenario))
        setScenario(data.scenarios.includes("checkout") ? "checkout" : data.scenarios[0] || "");
      const list = await syncList();
      if (!detail && list.length) setSeed(String(Math.floor(Math.random() * 1000000) + 1));
      const current = list.find((item) => item.id === detail?.incident.id) ?? list[0];
      if (current) await open(current.id);
      else setDetail(undefined);
    });
  }

  useEffect(() => {
    const navigate = () => {
      setPage(currentPage());
      if (!window.location.hash.startsWith("#source-")) {
        window.requestAnimationFrame(() => {
          heading.current?.focus({ preventScroll: true });
          window.scrollTo(0, 0);
        });
      }
    };
    window.addEventListener("hashchange", navigate);
    return () => window.removeEventListener("hashchange", navigate);
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: refresh only on navigation
  useEffect(() => {
    document.title = pages[page] + " | Yellow Magpie Nest";
    void refresh();
  }, [page]);

  async function create(file?: File) {
    const payload = file
      ? { incident: await readIncident(file) }
      : { scenario, seed: Number(seed) };
    const { incident, report } = await api<{ incident: Incident; report: Report }>(
      "/incidents",
      "POST",
      payload,
    );
    setDetail({ incident, reports: [report] });
    setReportId(report.id);
    if (!file) setSeed(String((Number(seed) + 1) % 2147483648));
    await syncList();
  }

  async function retry() {
    if (!detail) return;
    const next = await api<Report>(`${pathFor(detail.incident.id)}/analyses`, "POST");
    setDetail({ ...detail, reports: [...detail.reports, next] });
    setReportId(next.id);
    await syncList();
  }

  async function review() {
    if (!detail || !report) return;
    const next = await api<Report>(`/reports/${encodeURIComponent(report.id)}`, "PATCH", {
      reviewed: true,
    });
    setDetail({ ...detail, reports: detail.reports.map((r) => (r.id === next.id ? next : r)) });
  }

  return (
    <>
      <header className="masthead">
        <div className="wrap top">
          <div className="brand">
            <img src="/magpie.svg" alt="" width="48" height="44" />
            Yellow Magpie Nest
          </div>
          <nav aria-label="Workspace">
            {([
              ["workbench", "Workbench", Play],
              ["models", "Models", HardDrive],
              ["cases", "Cases", Folders],
              ["library", "Library", BookOpen],
              ["pipeline", "Pipeline & Project", Workflow],
            ] as const).map(([key, label, Icon]) => (
              <a key={key} href={"#" + key} aria-current={page === key ? "page" : undefined}>
                <Icon aria-hidden="true" />{label}
              </a>
            ))}
          </nav>
          <div className="model">
            <span className="local-dot" aria-hidden="true" />
            {archive ? "IT archive" : page === "models" ? "Storage" : catalog?.model === "fake" ? "Fake provider" : "Local only"}
          </div>
          <ThemeSwitch />
        </div>
      </header>
      <main className="wrap dashboard">
        <div className="between heading">
          <div>
            <span className="eyebrow">{archive ? "Archive" : page === "pipeline" ? "Behind the benchmark" : page === "models" ? "Local runtime" : page === "library" ? "Reference collection" : catalog?.model === "fake" ? "Simulated provider" : "Local benchmarks"}</span>
            <h1 ref={heading} tabIndex={-1}>{pages[page]}</h1>
          </div>
          {page !== "pipeline" && (
            <button type="button" className="secondary" onClick={refresh} disabled={!!busy}>
              <RefreshCw /> Refresh
            </button>
          )}
        </div>
        {archive && (
          <div className="between archive-nav">
            <strong>Original IT workspace</strong>
            <button className="secondary" type="button" disabled={!!busy}
              onClick={() => {
                const next = evaluation ? "incidents" : "evaluation";
                if (initialStudio) window.location.hash = next;
                else setPage(next);
              }}>
              {evaluation ? "Incidents" : "Evaluation"}
            </button>
          </div>
        )}
        {page === "incidents" && <Guide />}
        {page === "incidents" && catalog?.templates && <Templates rows={catalog.templates} />}
        {busy && (
          <div className="notice" role="status">
            <LoaderCircle className="spin" />
            {busy}…
          </div>
        )}
        {error && (
          <div className="notice fault" role="alert">
            {error}
          </div>
        )}
        {visited && catalog && (
          <div hidden={!studio}>
            <Workbench catalog={catalog} revision={revision} />
          </div>
        )}
        {catalog && (page === "cases" || editingCases) && (
          <div hidden={page !== "cases"}>
            <Cases catalog={catalog} refresh={refresh} onEditing={setEditingCases} />
          </div>
        )}
        {page === "cases" ? null : page === "models" ? <Models key={modelRefresh} /> : page === "pipeline" ? <Pipeline fake={catalog?.model === "fake"} /> : page === "library" ? (
          catalog && <Library catalog={catalog} />
        ) : studio ? null : evaluation ? (
          !busy && !error && <Evaluation rows={rows} />
        ) : (
          <div className="grid">
            <aside>
              <form
                className="panel generator"
                onSubmit={(e) => {
                  e.preventDefault();
                  void run("Analyzing synthetic incident", () => create(), true);
                }}
              >
                <h2>New incident</h2>
                <div className="fields">
                  <label>
                    Scenario
                    <select
                      required
                      disabled={!!busy}
                      aria-describedby="scenario-help"
                      value={scenario}
                      onChange={(e) => setScenario(e.target.value)}
                    >
                      {catalog?.scenarios.map((s) => (
                        <option key={s} value={s}>
                          {s.replaceAll("_", " ")}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Seed
                    <input
                      type="number"
                      min="0"
                      max="2147483647"
                      required
                      aria-describedby="seed-help"
                      value={seed}
                      disabled={!!busy}
                      onChange={(e) => setSeed(e.target.value)}
                    />
                  </label>
                </div>
                <ScenarioHelp scenario={scenario} />
                <button type="submit" disabled={!!busy || !scenario} className="primary">
                  <Play />
                  Generate &amp; analyze
                </button>
                <input
                  hidden
                  ref={input}
                  type="file"
                  accept=".json"
                  aria-label="Synthetic JSON file"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) void run("Analyzing imported incident", () => create(file), true, () => importButton.current?.focus());
                  }}
                />
                <button
                  type="button"
                  className="upload" ref={importButton}
                  disabled={!!busy}
                  onClick={() => input.current?.click()}
                >
                  <ArrowUpFromLine />
                  Import synthetic JSON
                </button>
              </form>
              <section className="panel inbox">
                <h2>
                  Saved incidents <span className="count">{items.length}</span>
                </h2>
                {!items.length && !busy && <p>Generated incidents appear here.</p>}
                <div className="list">
                  {items.map((item) => (
                    <button
                      type="button"
                      key={item.id}
                      disabled={!!busy}
                      aria-pressed={item.id === detail?.incident.id}
                      onClick={() => run("Loading report", () => open(item.id)).then(() => actions.current?.focus())}
                    >
                      <span>
                        {item.title || item.id}
                        <small>
                          {timestamp(item.occurred_at)} UTC
                          {item.latest_report_id ? "" : " · No report"}
                        </small>
                      </span>
                      <ChevronRight />
                    </button>
                  ))}
                </div>
                <div ref={actions} tabIndex={-1}>
                  {detail && (
                  <Manage
                    key={detail.incident.id}
                    kind="incidents"
                    id={detail.incident.id}
                    title={items.find((i) => i.id === detail.incident.id)?.title || ""}
                    count={detail.reports.length}
                    disabled={!!busy}
                    refresh={async (deleted) => {
                      if (deleted) setDetail(undefined);
                      await syncList();
                    }}
                  />
                  )}
                </div>
              </section>
            </aside>
            <div ref={workspace} tabIndex={-1} className="workspace">
              {detail ? (
                <>
                  <OriginalExpected
                    key={`gold${detail.incident.id}`}
                    id={detail.incident.id}
                    report={report}
                  />
                  <Review
                    detail={detail}
                    report={report}
                    pending={!!busy}
                    select={setReportId}
                    retry={() => run("Analyzing again", retry)}
                    review={() => run("Recording review", review)}
                  />
                </>
              ) : (
                !busy &&
                !error && (
                  <section className="panel empty">
                    <Nest />
                    <h2>Start with a synthetic incident</h2>
                    <p>
                      Choose a scenario and seed, then generate a report to trace the diagnosis back
                      to observations and runbook excerpts.
                    </p>
                    <div className="steps">
                      Generate <ArrowRight /> Inspect evidence <ArrowRight /> Review
                    </div>
                  </section>
                )
              )}
            </div>
          </div>
        )}
        {!archive && (
          <footer className="archive-links">
            <span>Original IT workspace</span>
            <a href="#incidents">Saved incidents</a>
            <a href="#evaluation">Frozen evaluation</a>
          </footer>
        )}
      </main>
    </>
  );
}
