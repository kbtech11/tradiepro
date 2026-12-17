import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { PrismaClient, UserRole, FollowUpChannel } from "@prisma/client";
import bcrypt from "bcryptjs";

// The Prisma CLI loads .env, but `tsx prisma/seed.ts` does not. Load it before
// constructing PrismaClient so the seed can read both credentials and DATABASE_URL.
const envPath = resolve(process.cwd(), ".env");
if (existsSync(envPath)) {
  for (const rawLine of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator < 1) continue;
    const key = line.slice(0, separator).trim();
    let value = line.slice(separator + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

const prisma = new PrismaClient();

async function main() {
  const adminEmail = process.env.SEED_ADMIN_EMAIL;
  const adminPassword = process.env.SEED_ADMIN_PASSWORD;
  const adminName = process.env.SEED_ADMIN_NAME || "Site Administrator";
  const companyName = process.env.SEED_COMPANY_NAME || "TradiePro Services Pty Ltd";

  if (!adminEmail || !adminPassword) {
    throw new Error(
      "SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD must be set in environment variables to seed the initial admin."
    );
  }

  console.log("Seeding TradiePro foundation data...");

  // 1. First Admin User (from env vars)
  const passwordHash = await bcrypt.hash(adminPassword, 12);
  await prisma.user.upsert({
    where: { email: adminEmail.toLowerCase().trim() },
    update: {},
    create: {
      email: adminEmail.toLowerCase().trim(),
      passwordHash,
      name: adminName,
      role: UserRole.ADMIN,
      isActive: true,
    },
  });

  // 2. Role Permissions matrix
  const rolePermissions: Array<{ role: UserRole; permission: string; description: string }> = [
    { role: "ADMIN", permission: "*", description: "Full system access" },
    { role: "STAFF", permission: "jobs:own", description: "View and update assigned jobs" },
    { role: "STAFF", permission: "crm:own", description: "Manage own leads, clients, and bookings" },
    { role: "STAFF", permission: "hr:self", description: "Manage own profile, documents, leave, timesheets, payslips" },
    { role: "STAFF", permission: "hazards:create", description: "Report hazards and issues" },
    { role: "CLIENT", permission: "portal:own", description: "View own quotes, agreements, jobs, invoices, and messages" },
  ];

  for (const rp of rolePermissions) {
    await prisma.rolePermission.upsert({
      where: { role_permission: { role: rp.role, permission: rp.permission } },
      update: { description: rp.description },
      create: rp,
    });
  }

  // 3. Default Company Settings
  const defaultSettings: Array<{ key: string; value: object }> = [
    {
      key: "company_profile",
      value: {
        companyName,
        tradingName: companyName,
        registrationNumber: "",
        phone: "",
        email: adminEmail,
        website: "",
        address: "",
        physicalAddressFooter: "",
      },
    },
    {
      key: "localization",
      value: {
        currency: "AUD",
        currencySymbol: "$",
        taxName: "GST",
        taxRatePercent: 10,
        timezone: "Australia/Sydney",
        dateFormat: "DD/MM/YYYY",
      },
    },
    {
      key: "mileage_settings",
      value: {
        rateCentsPerKm: 85,
      },
    },
    {
      key: "notification_settings",
      value: {
        notifyOnNewLead: true,
        notifyOnAssignment: true,
        notifyOnReschedule: true,
        notifyOnCancel: true,
        notifyOnQuoteAccepted: true,
        notifyOnPaymentReceived: true,
        notifyOnDocumentExpiryDays: 30,
        notifyOnFollowUpDue: true,
      },
    },
  ];

  for (const s of defaultSettings) {
    await prisma.setting.upsert({
      where: { key: s.key },
      update: {},
      create: { key: s.key, value: s.value },
    });
  }

  // 4. Default Letterhead
  const existingLetterhead = await prisma.letterhead.findFirst({ where: { isDefault: true } });
  if (!existingLetterhead) {
    await prisma.letterhead.create({
      data: {
        name: "Primary Company Letterhead",
        companyName,
        email: adminEmail,
        primaryColor: "#0c203e",
        accentColor: "#1a3f73",
        footerHtml: `<p>${companyName} — Thank you for your business.</p>`,
        signatureBlockHtml: `<p>Authorised Representative,<br/><strong>${companyName}</strong></p>`,
        isDefault: true,
      },
    });
  }

  // 5. Default Service Types
  const serviceTypes = [
    { name: "General Maintenance", description: "Standard repair and maintenance callout", defaultDurationMinutes: 60, defaultPriceCents: 15000, sortOrder: 1 },
    { name: "Inspection & Quote", description: "On-site inspection and formal quotation", defaultDurationMinutes: 45, defaultPriceCents: 0, sortOrder: 2 },
    { name: "Installation", description: "Full supply and installation service", defaultDurationMinutes: 180, defaultPriceCents: 45000, sortOrder: 3 },
    { name: "Emergency Callout", description: "Urgent priority response service", defaultDurationMinutes: 90, defaultPriceCents: 28000, sortOrder: 4 },
    { name: "Scheduled Servicing", description: "Routine preventative maintenance", defaultDurationMinutes: 60, defaultPriceCents: 18000, sortOrder: 5 },
  ];

  for (const st of serviceTypes) {
    await prisma.serviceType.upsert({
      where: { name: st.name },
      update: {},
      create: st,
    });
  }

  // 6. Default Sequence Counters
  const counters = [
    { key: "JOB", prefix: "JOB-", currentValue: 1000, padding: 5 },
    { key: "QUOTE", prefix: "QUO-", currentValue: 1000, padding: 5 },
    { key: "INVOICE", prefix: "INV-", currentValue: 1000, padding: 5 },
    { key: "RECEIPT", prefix: "RCT-", currentValue: 1000, padding: 5 },
    { key: "BOOKING", prefix: "BKG-", currentValue: 1000, padding: 5 },
    { key: "PAYRUN", prefix: "PRN-", currentValue: 1000, padding: 5 },
  ];

  for (const c of counters) {
    await prisma.sequenceCounter.upsert({
      where: { key: c.key },
      update: {},
      create: c,
    });
  }

  // 7. Default Follow-Up Rules
  const existingRule = await prisma.followUpRule.findFirst({
    where: { name: "Unbooked Lead Recovery" },
  });
  if (!existingRule) {
    await prisma.followUpRule.create({
      data: {
        name: "Unbooked Lead Recovery",
        description: "Automatically follows up new, contacted, or postponed leads that have not yet booked.",
        isActive: true,
        triggerStatuses: ["NEW", "CONTACTED", "FOLLOW_UP", "POSTPONED"],
        delayMinutesFirst: 60,
        quietHoursStart: "20:00",
        quietHoursEnd: "08:00",
        maxAttempts: 3,
        stopOnBooked: true,
        stopOnLost: true,
        stopOnReply: true,
        stopOnUnsubscribe: true,
        steps: {
          create: [
            {
              stepOrder: 1,
              channel: FollowUpChannel.EMAIL,
              delayHours: 1,
              subject: "Checking in on your {{service.name}} enquiry",
              bodyTemplate:
                "<p>Hi {{lead.name}},</p><p>Thanks for reaching out to {{company.name}} regarding {{service.name}}. Would you like us to lock in a time that suits you?</p><p>Reply to this email or call us anytime.</p>",
            },
            {
              stepOrder: 2,
              channel: FollowUpChannel.TASK,
              delayHours: 24,
              bodyTemplate: "Call {{lead.name}} ({{lead.phone}}) to confirm availability and book site visit.",
              taskTitleTemplate: "Follow-up call: {{lead.name}}",
            },
            {
              stepOrder: 3,
              channel: FollowUpChannel.EMAIL,
              delayHours: 72,
              subject: "Still need help with {{service.name}}?",
              bodyTemplate:
                "<p>Hi {{lead.name}},</p><p>Just a quick note to see if you still need assistance at {{lead.address}}. We have slots available this week.</p>",
            },
          ],
        },
      },
    });
  }

  const existingQuoteRule = await prisma.followUpRule.findFirst({
    where: { name: "Pending Quote Follow-Up" },
  });
  if (!existingQuoteRule) {
    await prisma.followUpRule.create({
      data: {
        name: "Pending Quote Follow-Up",
        description: "Follows up quotes that have been sent without acceptance or decline.",
        isActive: true,
        triggerStatuses: ["QUOTE_SENT"],
        delayMinutesFirst: 1440,
        quietHoursStart: "20:00",
        quietHoursEnd: "08:00",
        maxAttempts: 2,
        stopOnBooked: true,
        stopOnLost: true,
        stopOnReply: true,
        stopOnUnsubscribe: true,
        steps: {
          create: [
            {
              stepOrder: 1,
              channel: FollowUpChannel.EMAIL,
              delayHours: 48,
              subject: "Questions about your quote from {{company.name}}?",
              bodyTemplate:
                "<p>Hi {{lead.name}},</p><p>We sent over your quote recently. Let us know if you have any questions or would like to proceed.</p>",
            },
            {
              stepOrder: 2,
              channel: FollowUpChannel.TASK,
              delayHours: 96,
              bodyTemplate: "Follow up {{lead.name}} regarding pending quote.",
              taskTitleTemplate: "Quote follow-up: {{lead.name}}",
            },
          ],
        },
      },
    });
  }

  // 8. Integration Placeholders (all unconfigured/disabled until admin enters real credentials)
  const integrations = [
    { provider: "EMAIL" as const, displayName: "Email Provider (SMTP / Resend / SendGrid / SES)" },
    { provider: "SMS" as const, displayName: "SMS Provider (Twilio)" },
    { provider: "STRIPE" as const, displayName: "Stripe Online Payments" },
    { provider: "META" as const, displayName: "Meta Ads & Conversions API" },
    { provider: "GOOGLE_ADS" as const, displayName: "Google Ads & Offline Conversions" },
    { provider: "STORAGE" as const, displayName: "S3-Compatible Object Storage" },
    { provider: "OUTBOUND_WEBHOOK" as const, displayName: "Outbound Webhooks" },
  ];

  for (const integ of integrations) {
    await prisma.integration.upsert({
      where: { provider: integ.provider },
      update: {},
      create: {
        provider: integ.provider,
        displayName: integ.displayName,
        isEnabled: false,
      },
    });
  }

  console.log("TradiePro foundation seed completed.");
}

main()
  .catch((e) => {
    console.error("Seed error:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
