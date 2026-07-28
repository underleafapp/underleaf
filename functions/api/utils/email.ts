export async function sendWelcomeEmail(
  resendApiKey: string,
  to: string,
  name: string | null,
  frontendUrl: string,
): Promise<void> {
  const html = buildWelcomeEmail(name, frontendUrl)

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${resendApiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: "Underleaf <invites@underleaf.xyz>",
      to,
      subject: "You're in! Welcome to Underleaf",
      html,
    }),
  })

  if (!res.ok) {
    const body = await res.text()
    throw new Error(`Resend error ${res.status}: ${body}`)
  }
}

function buildWelcomeEmail(name: string | null, frontendUrl: string): string {
  const greeting = name ? `Hey ${name},` : "Hey there,"
  const dashboardUrl = `${frontendUrl}/home`

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="margin:0;padding:0;background-color:#0a0a0a;font-family:'Geist Variable',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#0a0a0a;">
    <tr>
      <td align="center" style="padding:48px 20px;">
        <table width="480" cellpadding="0" cellspacing="0" style="max-width:480px;">
          <tr>
            <td align="center" style="padding-bottom:36px;">
              <img src="${frontendUrl}/underleaf-icon.png" alt="Underleaf" width="40" height="40" style="display:block;outline:none;border:none;" />
            </td>
          </tr>
          <tr>
            <td style="background-color:#1a1a1a;border-radius:12px;padding:40px;text-align:center;">
              <table cellpadding="0" cellspacing="0" style="margin:0 auto 24px;">
                <tr>
                  <td style="border:1px solid rgba(251,146,60,0.4);border-radius:100px;padding:4px 12px;font-size:11px;color:#fb923c;text-transform:uppercase;letter-spacing:0.1em;font-weight:600;">
                    EARLY ACCESS
                  </td>
                </tr>
              </table>
              <h1 style="color:#ffffff;font-size:24px;font-weight:600;margin:0 0 12px;">
                You're in!
              </h1>
              <p style="color:#a1a1aa;font-size:14px;line-height:1.7;margin:0 0 8px;">
                ${greeting}
              </p>
              <p style="color:#a1a1aa;font-size:14px;line-height:1.7;margin:0 0 32px;">
                Your waitlist days are over — start creating beautiful PDFs with our AI-powered editor.
              </p>
              <table cellpadding="0" cellspacing="0" style="margin:0 auto;">
                <tr>
                  <td style="background-color:#ffffff;border-radius:12px;padding:0;">
                    <a href="${dashboardUrl}" style="display:inline-block;padding:12px 24px;font-size:14px;font-weight:500;color:#0a0a0a;text-decoration:none;">
                      Go to Dashboard →
                    </a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td align="center" style="padding-top:32px;font-size:12px;color:#52525b;">
              &copy; 2026 Underleaf. All rights reserved.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`
}
