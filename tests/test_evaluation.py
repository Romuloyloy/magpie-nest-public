from backend import data, analysis
from benchmarks.run import assess, summarize


def test_scoring_counts_errors_and_gaps():
    gold = data.cases("dev")[0]
    item = data.generate(gold["scenario"], gold["seed"])
    docs = data.chunks()[:1]
    report = analysis.analyze(item, docs, "fake")
    assert (
        report["recommendation"]["text"]
        == "Check active connections before escalation."
    )
    row = assess(gold, report, docs)
    missing = assess(gold, {}, [])
    result = summarize(
        [
            dict(row, metrics={}, seconds=1, error=None),
            dict(missing, metrics={}, seconds=2, error="timeout"),
        ]
    )
    assert result["accuracy"] == 0.5
    assert result["production_valid"] == 0.5
    assert result["errors"] == 1
    assert result["abstention_recall"] is None
    assert result["guide_precision"] == 1
