import { NextResponse } from "next/server";
import { isPortalFeatureEnabled } from "@/lib/portal-features";
import { countProjectsToMark } from "@/lib/project-submissions-server";
import { getMentorWorkspace } from "@/lib/workspace";

export const dynamic = "force-dynamic";

// How many student projects are waiting for the signed-in mentor's academy.
export async function GET() {
  const workspace = await getMentorWorkspace();
  if (!workspace) return NextResponse.json({ count: 0 }, { status: 401 });
  if (!isPortalFeatureEnabled(workspace.studentPortalFeatures, "projects", workspace.accessModel)) {
    return NextResponse.json({ count: 0 });
  }
  return NextResponse.json({ count: await countProjectsToMark(workspace.traderId) });
}
