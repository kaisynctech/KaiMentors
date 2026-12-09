import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { resolveActiveTraderId } from "@/lib/active-workspace";

const optionalUrl = z.preprocess(
  (value) => (value === "" ? null : value),
  z.string().url().max(500).nullable(),
);

const brandingSchema = z.object({
  portalName: z.string().trim().min(2).max(120),
  primaryColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  accentColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  heroTitle: z.string().trim().min(3).max(180),
  heroSubtitle: z.string().trim().max(320).nullable(),
  welcomeMessage: z.string().trim().min(1).max(600),
  whatsappNumber: z.preprocess(
    (value) => (value === "" ? null : value),
    z
      .string()
      .trim()
      .max(32)
      .regex(/^\+?[0-9 ()-]+$/)
      .nullable(),
  ),
  telegramUrl: optionalUrl,
  instagramUrl: optionalUrl,
  facebookUrl:  optionalUrl,
  youtubeUrl:   optionalUrl,
  twitterUrl:   optionalUrl,
  tiktokUrl:    optionalUrl,
  linkedinUrl:  optionalUrl,
  contactPhone: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    z.string().max(32).nullable().optional(),
  ),
  ctaLabel: z.string().trim().min(1).max(80),
  brokerCtaLabel: z.string().trim().min(1).max(80),
  isPublished: z.boolean(),
  academyDescription: z.string().trim().max(800).nullable(),
  contactEmail: z.preprocess((value) => value === "" ? null : value, z.string().email().max(320).nullable()),
  riskDisclosureTemplateId: z.string().uuid(),
  riskDisclosureEnabled: z.boolean(),
});

const allowedLogoTypes = new Map([
  ["image/png", "png"],
  ["image/jpeg", "jpg"],
  ["image/webp", "webp"],
  ["image/svg+xml", "svg"],
]);

export async function POST(request: Request) {
  const supabase = await createClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Portal branding is not configured." },
      { status: 503 },
    );
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  }

  const activeTraderId = await resolveActiveTraderId(supabase, user.id);
  const membership = activeTraderId ? { trader_id: activeTraderId } : null;
  if (!membership) {
    return NextResponse.json(
      { error: "No mentor workspace was found." },
      { status: 403 },
    );
  }

  const formData = await request.formData();
  const parsed = brandingSchema.safeParse({
    portalName: formData.get("portalName"),
    primaryColor: formData.get("primaryColor"),
    accentColor: formData.get("accentColor"),
    heroTitle: formData.get("heroTitle"),
    heroSubtitle: formData.get("heroSubtitle") || null,
    welcomeMessage: formData.get("welcomeMessage"),
    whatsappNumber: formData.get("whatsappNumber") || null,
    telegramUrl:  formData.get("telegramUrl") || null,
    instagramUrl: formData.get("instagramUrl") || null,
    facebookUrl:  formData.get("facebookUrl") || null,
    youtubeUrl:   formData.get("youtubeUrl") || null,
    twitterUrl:   formData.get("twitterUrl") || null,
    tiktokUrl:    formData.get("tiktokUrl") || null,
    linkedinUrl:  formData.get("linkedinUrl") || null,
    contactPhone: formData.get("contactPhone") || null,
    ctaLabel: formData.get("ctaLabel"),
    brokerCtaLabel: formData.get("brokerCtaLabel"),
    isPublished: formData.get("isPublished") === "true",
    academyDescription: formData.get("academyDescription") || null,
    contactEmail: formData.get("contactEmail") || null,
    riskDisclosureTemplateId: formData.get("riskDisclosureTemplateId"),
    riskDisclosureEnabled: formData.get("riskDisclosureEnabled") === "on",
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Please check the branding details and try again." },
      { status: 400 },
    );
  }

  const { data: portal } = await supabase
    .from("portals")
    .select("id,slug,logo_path")
    .eq("trader_id", membership.trader_id)
    .maybeSingle();
  if (!portal) {
    return NextResponse.json(
      { error: "Your portal could not be found." },
      { status: 404 },
    );
  }

  const { data: approvedRiskTemplate } = await supabase.from("risk_disclosure_templates").select("id").eq("id", parsed.data.riskDisclosureTemplateId).eq("is_active", true).maybeSingle();
  if (!approvedRiskTemplate) return NextResponse.json({ error: "Select an approved risk disclosure." }, { status: 400 });

  let logoPath = portal.logo_path as string | null;
  const logo = formData.get("logo");
  if (logo instanceof File && logo.size > 0) {
    const extension = allowedLogoTypes.get(logo.type);
    if (!extension || logo.size > 5 * 1024 * 1024) {
      return NextResponse.json(
        { error: "Use a PNG, JPG, WebP, or SVG logo smaller than 5 MB." },
        { status: 400 },
      );
    }

    const nextLogoPath = `${membership.trader_id}/portal-logo-${Date.now()}.${extension}`;
    const { error: uploadError } = await supabase.storage
      .from("portal-branding")
      .upload(nextLogoPath, logo, {
        cacheControl: "3600",
        contentType: logo.type,
        upsert: false,
      });
    if (uploadError) {
      return NextResponse.json(
        { error: "The logo could not be uploaded." },
        { status: 400 },
      );
    }
    logoPath = nextLogoPath;
  }

  const branding = parsed.data;
  const { error: updateError } = await supabase
    .from("portals")
    .update({
      portal_name: branding.portalName,
      logo_path: logoPath,
      primary_color: branding.primaryColor,
      accent_color: branding.accentColor,
      hero_title: branding.heroTitle,
      hero_subtitle: branding.heroSubtitle,
      welcome_message: branding.welcomeMessage,
      whatsapp_number: branding.whatsappNumber,
      telegram_url:  branding.telegramUrl,
      instagram_url: branding.instagramUrl,
      facebook_url:  branding.facebookUrl,
      youtube_url:   branding.youtubeUrl,
      twitter_url:   branding.twitterUrl,
      tiktok_url:    branding.tiktokUrl,
      linkedin_url:  branding.linkedinUrl,
      contact_phone: branding.contactPhone,
      cta_label: branding.ctaLabel,
      broker_cta_label: branding.brokerCtaLabel,
      is_published: branding.isPublished,
      academy_description: branding.academyDescription,
      contact_email: branding.contactEmail,
      risk_disclosure_template_id: branding.riskDisclosureTemplateId,
      risk_disclosure_enabled: branding.riskDisclosureEnabled,
    })
    .eq("id", portal.id)
    .eq("trader_id", membership.trader_id);

  if (updateError) {
    if (logoPath && logoPath !== portal.logo_path) {
      await supabase.storage.from("portal-branding").remove([logoPath]);
    }
    const duplicateSlug = updateError.code === "23505";
    return NextResponse.json(
      {
        error: duplicateSlug
          ? "That portal address is already in use."
          : "Your branding changes could not be saved.",
      },
      { status: duplicateSlug ? 409 : 400 },
    );
  }

  if (portal.logo_path && logoPath !== portal.logo_path) {
    await supabase.storage.from("portal-branding").remove([portal.logo_path]);
  }

  return NextResponse.json({
    status: "saved",
    slug: portal.slug,
    logoPath,
  });
}
