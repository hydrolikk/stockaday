"use client";

import Link, { useLinkStatus } from "next/link";
import type { ComponentProps } from "react";
import { useLoadingPage } from "./pageLoad";

/** A link to another page of the site that shows the loading placeholder while it loads (SPEC §5.4). */
export function PageLink({ href, children, ...rest }: Omit<ComponentProps<typeof Link>, "href"> & { href: string }) {
  return (
    <Link href={href} {...rest}>
      {children}
      <Reporter href={href} />
    </Link>
  );
}

// useLinkStatus only works inside the link it reports on.
function Reporter({ href }: { href: string }) {
  const { pending } = useLinkStatus();
  useLoadingPage(pending ? href : null);
  return null;
}
