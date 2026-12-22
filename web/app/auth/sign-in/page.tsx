import type { Metadata } from "next";
import { googleErrorText } from "@/lib/google";
import { AuthPage } from "../AuthPage";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Log in" };

export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string; reset?: string; error?: string | string[] }> }) {
  const { next, reset, error } = await searchParams;
  const notice = reset ? "Your password has been changed. Log in with the new one." : undefined;
  return <AuthPage mode="sign-in" nextParam={next} notice={notice} error={googleErrorText(error)} />;
}
