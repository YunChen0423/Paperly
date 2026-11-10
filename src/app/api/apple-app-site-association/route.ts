const defaultBundleId = "app.paperly.companion";

export const dynamic = "force-dynamic";

export function GET() {
  const teamId = process.env.APPLE_TEAM_ID?.trim();
  const bundleId = process.env.PAPERLY_COMPANION_BUNDLE_ID?.trim() || defaultBundleId;

  if (!teamId) {
    return Response.json(
      { error: "Universal Links are pending Apple Developer enrollment." },
      {
        status: 503,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }

  return Response.json(
    {
      applinks: {
        details: [
          {
            appIDs: [`${teamId}.${bundleId}`],
            components: [
              {
                "/": "/open/reader",
                comment: "Open the Paperly desktop reader.",
              },
            ],
          },
        ],
      },
    },
    {
      headers: {
        "Cache-Control": "public, max-age=3600",
        "Content-Type": "application/json",
      },
    },
  );
}
