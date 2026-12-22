import { type ChartEvent, eventType, YEAR_PAGE, yearsForList } from "@/lib/events";
import { formatDate, formatEventTime } from "@/lib/format";
import { companyName } from "@/lib/names";
import { aboutCompany } from "@/lib/relevance";
import styles from "./EventLinks.module.css";
import { ShowMore } from "./ShowMore";

// Every event that can appear on the chart, newest first, folded by year (SPEC §5.3): the filings
// and the headlines about the company, then the other headlines the news feed gave for it, folded
// under "Related coverage". Also the accessible alternative to the dots, for keyboard and
// screen-reader users.
export function EventLinks({ events, securityName, ticker }: {
  events: ChartEvent[]; securityName: string; ticker: string;
}) {
  const about = aboutCompany(securityName, ticker);
  const name = companyName(securityName);
  const related = events.filter((e) => e.kind === "news" && !about(e.title))
    .sort((a, b) => b.at.localeCompare(a.at));
  const years = yearsForList(events.filter((e) => e.kind === "filing" || about(e.title)));
  const filings = events.filter((e) => e.kind === "filing").length;
  const news = events.length - filings;
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  return (
    <section id="news" className="open-section" aria-labelledby="events-title" data-testid="event-links">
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
            {related.length > 0 && news > related.length && ` Headlines about ${name} come first.`}
            {" "}Headlines link to the publisher; only the headline is shown here.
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
          {related.length > 0 && (
            <details className={styles.year} data-testid="related-news">
              <summary>Related coverage <span className="muted">({related.length})</span></summary>
              <p className={styles.intro}>
                Headlines our news feed lists for {name} that do not name it, or name it only among
                others: rivals, market reports and round-ups.
              </p>
              <EventList events={related.slice(0, YEAR_PAGE)} label="Related coverage" />
              {related.length > YEAR_PAGE && (
                <ShowMore count={related.length - YEAR_PAGE}>
                  <EventList events={related.slice(YEAR_PAGE)} label="Related coverage, more" />
                </ShowMore>
              )}
            </details>
          )}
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
