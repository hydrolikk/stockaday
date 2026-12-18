import type { Metadata } from "next";
import { AuthPage } from "../AuthPage";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Register" };

export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  return <AuthPage mode="sign-up" nextParam={(await searchParams).next} />;
}
