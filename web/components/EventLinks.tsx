import { type ChartEvent, eventType, YEAR_PAGE, yearsForList } from "@/lib/events";
import { formatDate, formatEventTime } from "@/lib/format";
import styles from "./EventLinks.module.css";
import { ShowMore } from "./ShowMore";

// Every event that can appear on the chart, newest first, folded by year (SPEC §5.3). Also
// the accessible alternative to the dots, for keyboard and screen-reader users.
export function EventLinks({ events }: { events: ChartEvent[] }) {
  const years = yearsForList(events);
  const filings = events.filter((e) => e.kind === "filing").length;
  const news = events.length - filings;
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  return (
    <section className="open-section" aria-labelledby="events-title" data-testid="event-links">
      <h2 id="events-title" className="section-title">News and filings</h2>
      {events.length === 0 ? (
        <p className="muted" style={{ margin: 0 }}>
          No events yet. SEC filings and news headlines are listed here, newest first.
        </p>
      ) : (
        <>
          <p className={styles.intro}>
            {plural(filings, "SEC filing")} over the last 10 years (yellow dots on the chart)
            {news > 0 ? ` and ${plural(news, "news headline")} (red dots)` : ""}.
            Headlines link to the publisher; only the headline is shown here.
          </p>
          {years.map(({ year, events: es, open }) => (
            <details key={year} className={styles.year} open={open} data-testid="event-year">
              <summary>
                {year} <span className="muted">({es.length})</span>
              </summary>
              <EventList events={es.slice(0, YEAR_PAGE)} label={year} />
              {es.length > YEAR_PAGE && (
                <ShowMore count={es.length - YEAR_PAGE}>
                  <EventList events={es.slice(YEAR_PAGE)} label={`${year}, more`} />
                </ShowMore>
              )}
            </details>
          ))}
        </>
      )}
    </section>
  );
}

function EventList({ events, label }: { events: ChartEvent[]; label: string }) {
  return (
    <ul className={styles.list} aria-label={label}>
      {events.map((e) => (
        <li key={e.id} className={styles.row} data-testid="event-row">
          <span className={`num ${styles.date}`}>
            <time dateTime={e.at} title={formatEventTime(e.at)}>{formatDate(e.session)}</time>
          </span>
          <span className={styles.type}>
            <span
              className={styles.swatch}
              data-kind={e.kind}
              aria-hidden="true"
            />
            {eventType(e)}
          </span>
          <a className={styles.title} href={e.url} target="_blank" rel="noopener noreferrer">
            {e.title}
            <span className="visually-hidden"> (opens {e.source} in a new tab)</span>
          </a>
          <span className={styles.source}>{e.source}</span>
        </li>
      ))}
    </ul>
  );
}
