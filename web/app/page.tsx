import { redirect } from "next/navigation";

// The stock of the day arrives in milestone 5; until then the homepage shows KO.
export default function Home() {
  redirect("/stock/KO");
}
