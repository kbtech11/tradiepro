import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getLocalizationSettings, getCompanyProfileSetting } from "@/lib/settings";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ user: null }, { status: 401 });
  }
  const [localization, company] = await Promise.all([
    getLocalizationSettings(),
    getCompanyProfileSetting(),
  ]);
  return NextResponse.json({ user, localization, company });
}
