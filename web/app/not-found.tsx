import Link from "next/link";
import { SearchBox } from "@/components/SearchBox";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { getViewer } from "@/lib/viewer";

export default async function NotFound() {
  const { premium } = await getViewer();
  return (
    <>
      <SiteHeader />
      <main className="container">
        <h1 className="page-title">Stock not found</h1>
        <p>
          That ticker is not one of the NYSE and Nasdaq companies we follow.
          {premium && " Search by ticker or name:"}
        </p>
        {premium && <div style={{ margin: "16px 0 24px" }}><SearchBox label="Search for a stock" /></div>}
        <p><Link href="/">Back to the stock of the day</Link></p>
      </main>
      <SiteFooter />
    </>
  );
}
