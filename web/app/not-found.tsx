import Link from "next/link";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";

export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main className="container">
        <h1>Stock not found</h1>
        <p>That ticker is not an NYSE common stock in our universe.</p>
        <p><Link href="/">Back to the stock of the day</Link></p>
      </main>
      <SiteFooter />
    </>
  );
}
