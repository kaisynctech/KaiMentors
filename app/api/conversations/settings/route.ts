import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

const schema = z.object({
  conversationId: z.string().uuid(),
  postPolicy: z.enum(["mentors_only", "everyone"]),
  allowPhotosVideos: z.boolean(),
  allowDocuments: z.boolean(),
  allowVoiceNotes: z.boolean(),
  slowModeSeconds: z.number().int().min(0).max(3600),
});

// Group settings: who can send and what students may send. Any mentor of
// the group's academy may change them; the database checks this.
export async function PATCH(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid settings." }, { status: 400 });
  }

  const supabase = await createClient();
  if (!supabase) {
    return NextResponse.json({ error: "Not configured." }, { status: 503 });
  }
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  }

  const { error } = await supabase.rpc("set_conversation_settings", {
    target_conversation_id: parsed.data.conversationId,
    target_post_policy: parsed.data.postPolicy,
    target_allow_photos_videos: parsed.data.allowPhotosVideos,
    target_allow_documents: parsed.data.allowDocuments,
    target_allow_voice_notes: parsed.data.allowVoiceNotes,
    target_slow_mode_seconds: parsed.data.slowModeSeconds,
  });
  if (error) {
    return NextResponse.json(
      { error: "Only mentors of this academy can change group settings." },
      { status: 403 },
    );
  }

  return NextResponse.json({ settings: parsed.data });
}
