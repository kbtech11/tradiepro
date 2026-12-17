import { prisma } from "./prisma";
import { DEFAULT_LOCALIZATION, type LocalizationSettings } from "./timezone";

export interface CompanyProfileSetting {
  companyName: string;
  tradingName?: string;
  registrationNumber?: string;
  phone?: string;
  email?: string;
  website?: string;
  address?: string;
  physicalAddressFooter?: string;
}

export async function getSettingValue<T>(key: string, fallback: T): Promise<T> {
  const row = await prisma.setting.findUnique({ where: { key } });
  if (!row || !row.value) return fallback;
  return { ...fallback, ...(row.value as object) } as T;
}

export async function getLocalizationSettings(): Promise<LocalizationSettings> {
  return getSettingValue<LocalizationSettings>(
    "localization",
    DEFAULT_LOCALIZATION
  );
}

export async function getCompanyProfileSetting(): Promise<CompanyProfileSetting> {
  return getSettingValue<CompanyProfileSetting>("company_profile", {
    companyName: process.env.SEED_COMPANY_NAME || "TradiePro Services Pty Ltd",
    tradingName: process.env.SEED_COMPANY_NAME || "TradiePro Services Pty Ltd",
    registrationNumber: "",
    phone: "",
    email: process.env.SEED_ADMIN_EMAIL || "",
    website: "",
    address: "",
    physicalAddressFooter: "",
  });
}

export async function getMileageRateCents(): Promise<number> {
  const val = await getSettingValue<{ rateCentsPerKm: number }>(
    "mileage_settings",
    { rateCentsPerKm: 85 }
  );
  return val.rateCentsPerKm ?? 85;
}
