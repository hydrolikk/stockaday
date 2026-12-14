import Link from "next/link";
import { SearchBox } from "@/components/SearchBox";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";

export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main className="container">
        <h1>Stock not found</h1>
        <p>That ticker is not an NYSE common stock in our universe. Search by ticker or name:</p>
        <div style={{ margin: "16px 0 24px" }}><SearchBox label="Search for a stock" /></div>
        <p><Link href="/">Back to the stock of the day</Link></p>
      </main>
      <SiteFooter />
    </>
  );
}
