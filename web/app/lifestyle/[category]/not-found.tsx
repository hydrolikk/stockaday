import { PageLink } from "@/components/PageLink";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { isDemo } from "@/lib/demo";

export default function CategoryNotFound() {
  const [href, label] = isDemo() ? ["/", "Back to the stock of the day"] : ["/lifestyle", "See everything on Lifestyle"];
  return (
    <>
      <SiteHeader />
      <main className="container">
        <h1 className="page-title">Page not found</h1>
        <p>There is nothing at this address.</p>
        <p><PageLink href={href}>{label}</PageLink></p>
      </main>
      <SiteFooter />
    </>
  );
}
