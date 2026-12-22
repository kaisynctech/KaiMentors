import "server-only";
import { requestHostname } from "@/lib/seo";

/** https://<the host this request came in on>, for absolute share links. */
export async function platformOrigin() {
  const host = await requestHostname();
  return host ? `https://${host}` : "https://mentors.kaisyncgroup.com";
}
