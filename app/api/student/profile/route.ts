import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { PROFILE_TRADING_LEVELS, PROFILE_YEARS_TRADING } from "@/lib/student-profile-options";

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value === "" ? null : value))
    .nullable();

const schema = z.object({
  applicationId: z.string().uuid(),
  fullName: z.string().trim().min(2).max(120),
  phoneNumber: z.string().trim().min(7).max(32).regex(/^\+?[0-9 ()-]+$/),
  country: optionalText(80),
  province: optionalText(80),
  tradingLevel: z
    .enum(PROFILE_TRADING_LEVELS.map((level) => level.value) as [string, ...string[]])
    .nullable(),
  yearsTrading: z
    .enum(PROFILE_YEARS_TRADING.map((option) => option.value) as [string, ...string[]])
    .nullable(),
  tradingChallenge: optionalText(500),
  notificationsOptIn: z.boolean(),
});

const PROFILE_COLUMNS =
  "id,trader_id,student_user_id,full_name,phone_number,country,province,trading_level,years_trading,trading_challenge,notifications_opt_in";

/**
 * A student updates their own profile for one academy. Only their own
 * application can be changed, and the XM ID and status are never touched here
 * (those change only through verification).
 */
export async function PATCH(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Check your details: name and phone number are required." },
      { status: 400 },
    );
  }
  const supabase = await createClient();
  const admin = createAdminClient();
  if (!supabase || !admin) {
    return NextResponse.json({ error: "Profiles are unavailable right now." }, { status: 503 });
  }
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  }

  const input = parsed.data;
  const { data: before } = await admin
    .from("student_applications")
    .select(PROFILE_COLUMNS)
    .eq("id", input.applicationId)
    .eq("student_user_id", user.id)
    .maybeSingle();
  if (!before) {
    return NextResponse.json({ error: "Profile not found." }, { status: 404 });
  }

  const changes = {
    full_name: input.fullName,
    phone_number: input.phoneNumber,
    country: input.country,
    province: input.province,
    trading_level: input.tradingLevel,
    years_trading: input.yearsTrading,
    trading_challenge: input.tradingChallenge,
    notifications_opt_in: input.notificationsOptIn,
  };
  const { error } = await admin
    .from("student_applications")
    .update(changes)
    .eq("id", before.id)
    .eq("student_user_id", user.id)
    .eq("trader_id", before.trader_id);
  if (error) {
    return NextResponse.json({ error: "Your profile could not be saved." }, { status: 500 });
  }

  // Name and phone also live on the student's sign-in profile.
  await admin
    .from("profiles")
    .update({ full_name: input.fullName, phone: input.phoneNumber })
    .eq("id", user.id);

  await admin.from("audit_logs").insert({
    trader_id: before.trader_id,
    actor_user_id: user.id,
    actor_role: "student",
    action: "student_profile_updated",
    entity_type: "student_applications",
    entity_id: before.id,
    old_data: {
      full_name: before.full_name,
      phone_number: before.phone_number,
      country: before.country,
      province: before.province,
      trading_level: before.trading_level,
      years_trading: before.years_trading,
      trading_challenge: before.trading_challenge,
      notifications_opt_in: before.notifications_opt_in,
    },
    new_data: changes,
  });

  return NextResponse.json({ status: "saved" });
}
