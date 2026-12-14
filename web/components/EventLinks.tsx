// Every article and filing on the chart, newest first (SPEC §5.3). Filings arrive in
// milestone 4 and news in milestone 7; until then this shows its empty state.
export function EventLinks() {
  return (
    <section className="card section" aria-labelledby="events-title">
      <h2 id="events-title" className="section-title">News and filings</h2>
      <p className="muted" style={{ margin: 0 }}>
        No events yet. SEC filings and news headlines will be listed here, newest first.
      </p>
    </section>
  );
}
