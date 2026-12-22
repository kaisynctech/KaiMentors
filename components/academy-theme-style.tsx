import { themeCss, themeFontsHref } from "@/lib/academy-theme";
import { getAcademyTheme } from "@/lib/academy-theme-server";

/** Puts the academy's look on the page. Renders nothing for academies without a theme. */
export async function AcademyThemeStyle({ traderId }: { traderId: string | null }) {
  if (!traderId) return null;
  const theme = await getAcademyTheme(traderId).catch(() => null);
  if (!theme) return null;
  const fonts = themeFontsHref(theme);
  return (
    <>
      {fonts ? (
        <>
          <link href="https://fonts.googleapis.com" rel="preconnect" />
          <link crossOrigin="" href="https://fonts.gstatic.com" rel="preconnect" />
          <link href={fonts} rel="stylesheet" />
        </>
      ) : null}
      {/* Built only from validated hex colours and a fixed font list (lib/academy-theme). */}
      <style dangerouslySetInnerHTML={{ __html: themeCss(theme) }} />
    </>
  );
}
