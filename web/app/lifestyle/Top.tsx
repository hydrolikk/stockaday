import styles from "./lifestyle.module.css";

/** The title, a line on what is here and the affiliate disclosure, above the first link to a shop. */
export function Top({ title, intro }: { title: string; intro: string }) {
  return (
    <>
      <h1 className="page-title">{title}</h1>
      {intro && <p className="page-intro">{intro}</p>}
      <p className={styles.disclosure} data-testid="affiliate-disclosure">
        If you buy through a link on this page, Stock A Day may earn a commission, at no extra cost to
        you. As an Amazon Associate I earn from qualifying purchases. Each shop sets its own prices.
      </p>
    </>
  );
}
