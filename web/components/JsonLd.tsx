/** Structured data (schema.org) for search engines and AI assistants. */
export function JsonLd({ data }: { data: object }) {
  // JSON.stringify output with "<" escaped cannot close the script element.
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />;
}
