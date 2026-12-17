import type { Metadata } from "next";
import { AuthPage } from "../AuthPage";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Sign in" };

export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string; reset?: string }> }) {
  const { next, reset } = await searchParams;
  const notice = reset ? "Your password has been changed. Sign in with the new one." : undefined;
  return <AuthPage mode="sign-in" nextParam={next} notice={notice} />;
}
