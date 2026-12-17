import { redirect } from "next/navigation";
import { getSessionUser, type SessionUser } from "@/lib/auth";
import { getCompanyProfileSetting } from "@/lib/settings";
import { AppShell } from "./app-shell";
import type { UserRole } from "@prisma/client";

export async function ProtectedShell({
  allowedRoles,
  children,
}: {
  allowedRoles?: UserRole[];
  children: React.ReactNode | ((user: SessionUser) => React.ReactNode);
}) {
  const user = await getSessionUser();
  if (!user) {
    redirect("/login");
  }
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    if (user.role === "CLIENT") redirect("/portal");
    if (user.role === "STAFF") redirect("/worker");
    redirect("/dashboard");
  }

  const company = await getCompanyProfileSetting();

  return (
    <AppShell
      user={{
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        clientId: user.clientId,
      }}
      companyName={company.companyName}
    >
      {typeof children === "function" ? children(user) : children}
    </AppShell>
  );
}
