import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";

export default async function HomePage() {
  const user = await getSessionUser();
  if (!user) {
    redirect("/login");
  }
  if (user.role === "CLIENT") {
    redirect("/portal");
  }
  if (user.role === "STAFF") {
    redirect("/worker");
  }
  redirect("/dashboard");
}
