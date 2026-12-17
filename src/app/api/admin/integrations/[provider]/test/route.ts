import { NextResponse } from "next/server";
import { requireAdmin, verifyCsrfRequest } from "@/lib/auth";
import { testIntegrationConnection } from "@/lib/integrations";
import { IntegrationProvider } from "@prisma/client";

export async function POST(
  req: Request,
  context: { params: Promise<{ provider: string }> }
) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const { provider } = await context.params;
  if (!Object.values(IntegrationProvider).includes(provider as IntegrationProvider)) {
    return NextResponse.json({ error: "Unknown provider" }, { status: 400 });
  }

  const result = await testIntegrationConnection(
    provider as IntegrationProvider
  );
  return NextResponse.json(result);
}
