import { AcademyThemeStyle } from "@/components/academy-theme-style";
import { traderForPortalSlug } from "@/lib/academy-theme-server";

/** The academy's own pages on the platform address (page, sign-in, join) wear its look. */
export default async function PortalLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const traderId = await traderForPortalSlug(slug);
  return (
    <>
      <AcademyThemeStyle traderId={traderId} />
      {children}
    </>
  );
}
