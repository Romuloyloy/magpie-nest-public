import { BookOpen, Check, CircleAlert, FileSearch, History, RefreshCw } from "lucide-react";
import { Inspect } from "./Inspect";
import type { Detail, Report } from "./api";
import { timestamp } from "./api";

function Citations({ ids, report }: { ids: string[]; report: Report }) {
  return ids.map((id) => {
    const i = report.sources.findIndex((s) => s.id === id);
    return i < 0 ? null : (
      <a
        key={id}
        className="cite"
        href={`#source-${i}`}
        aria-label={`View source ${i + 1}, ${report.sources[i].reference}`}
      >
        {i + 1}
      </a>
    );
  });
}

type Props = {
  detail: Detail;
  report?: Report;
  pending: boolean;
  select: (id: string) => void;
  retry: () => void;
  review: () => void;
};

export function Review({ detail, report, pending, select, retry, review }: Props) {
  const { incident, reports } = detail;
  const ticket = incident.observations.find((item) => item.kind === "ticket");
  return (
    <article className="review">
      <div className="between head">
        <div>
          <span className="eyebrow">Incident · {timestamp(incident.occurred_at)} UTC</span>
          <h2>{incident.id}</h2>
        </div>
        <button type="button" disabled={pending} onClick={retry} className="secondary">
          <RefreshCw />
          {report ? "Analyze again" : "Retry analysis"}
        </button>
      </div>
      {ticket && (
        <p className="ticketBrief">
          <strong>Original ticket · {ticket.service}</strong> {ticket.text}
        </p>
      )}
      {reports.length > 1 && (
        <label className="versions">
          <History /> Report
          <select value={report?.id} disabled={pending} onChange={(e) => select(e.target.value)}>
            {reports.map((r, i) => (
              <option key={r.id} value={r.id}>
                {i + 1} · {timestamp(r.created_at)} UTC · {r.reviewed ? "Reviewed" : "Open"}
              </option>
            ))}
          </select>
        </label>
      )}
      <Inspect key={report?.id} incident={incident} report={report} />
      <div className="detailGrid">
        <div>
          {report ? (
            <section className="panel analysis" key={report.id}>
              <div className="between">
                <h3>
                  <FileSearch /> Analysis
                </h3>
                <span className={`badge ${report.severity}`}>{report.severity}</span>
              </div>
              <p>Model configuration · {report.model || "Unrecorded"}</p>
              <h4>Affected service</h4>
              <p className="service">
                {report.affected_service}{" "}
                <Citations ids={report.classification_sources} report={report} />
              </p>
              {report.status === "abstained" ? (
                <div className="gap">
                  <h3>
                    <CircleAlert /> Analysis abstained
                  </h3>
                  <p>{report.reason}</p>
                </div>
              ) : (
                <>
                  <h4>Diagnosis</h4>
                  <p>
                    {report.diagnosis?.text}{" "}
                    <Citations ids={report.diagnosis?.citations ?? []} report={report} />
                  </p>
                  <div className="advice">
                    <h4>Recommended check</h4>
                    <p>
                      {report.recommendation?.text}{" "}
                      <Citations ids={report.recommendation?.citations ?? []} report={report} />
                    </p>
                  </div>
                </>
              )}
              <button
                type="button"
                className="dark"
                disabled={pending || report.reviewed}
                onClick={review}
              >
                <Check /> {report.reviewed ? "Reviewed" : "Mark reviewed"}
              </button>
              <small>Records your review only. No action is executed.</small>
            </section>
          ) : (
            <p className="panel pending">
              No report yet. Retry analysis when the local model is available.
            </p>
          )}
          <section className="timeline">
            <h3>
              Timeline <span className="count">{incident.observations.length}</span>
            </h3>
            <ol>
              {[...incident.observations]
                .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
                .map((o) => (
                  <li key={o.id}>
                    <small>
                      <time dateTime={o.at}>{new Date(o.at).toISOString().slice(11, 19)} UTC</time>{" "}
                      · {o.kind} · {o.service}
                    </small>
                    <p>{o.text}</p>
                    {o.kind === "metric" && (
                      <strong>
                        {o.name} · {o.value} {o.unit}
                      </strong>
                    )}
                  </li>
                ))}
            </ol>
          </section>
        </div>
        {report && (
          <section className="sources">
            <h3>
              <BookOpen /> Evidence <span className="count">{report.sources.length}</span>
            </h3>
            {!report.sources.length && <p>No supporting sources in this report.</p>}
            {report.sources.map((source, i) => (
              <article className="panel source" tabIndex={-1} id={`source-${i}`} key={source.id}>
                <h4>
                  <span className="number">{i + 1}</span> {source.kind}
                </h4>
                <p>{source.excerpt}</p>
                <small>
                  {source.reference} {source.revision && ` · ${source.revision}`}
                </small>
              </article>
            ))}
          </section>
        )}
      </div>
    </article>
  );
}
