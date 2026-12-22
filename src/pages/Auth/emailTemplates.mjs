const escapeHtml = (value = "") =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const sanitizeHttpUrl = (url = "") => {
  const trimmed = String(url ?? "").trim();
  if (/^https?:\/\//i.test(trimmed)) {
    return escapeHtml(trimmed);
  }
  return "";
};

export const getWelcomeEmailTemplate = (email, password) => {
  const safeEmail = escapeHtml(email);
  const safePassword = escapeHtml(password);
  return `
<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Welcome to SIB Portal</title>
</head>
<body style="margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f3f4f6; color: #111827;">
    <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background-color: #f3f4f6; padding: 40px 20px;">
        <tr>
            <td align="center">
                <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="max-width: 600px; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06);">
                    <!-- Header -->
                    <tr>
                        <td style="background-color: #ffffff; padding: 32px 40px; border-bottom: 1px solid #f3f4f6; text-align: center;">
                            <img src="https://www.senguntharinbusiness.in/assets/logo.webp" alt="SIB Logo" style="height: 60px; width: auto; max-width: 100%; display: block; margin: 0 auto;">
                        </td>
                    </tr>
                    
                    <!-- Content -->
                    <tr>
                        <td style="padding: 40px;">
                            <h1 style="margin: 0 0 24px; font-size: 24px; font-weight: 700; color: #111827; text-align: center;">Welcome to the SIB Portal!</h1>
                            
                            <p style="margin: 0 0 24px; font-size: 16px; line-height: 1.6; color: #4b5563;">
                                Your account has been successfully created. You can now log in to the portal and explore our exclusive business network.
                            </p>

                            <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 24px; margin-bottom: 24px;">
                                <h3 style="margin: 0 0 16px; font-size: 14px; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: 0.05em;">Your Login Credentials</h3>
                                <p style="margin: 0 0 12px; font-size: 16px; color: #1e293b;">
                                    <strong>Username:</strong> <span style="color: #059669;">${safeEmail}</span>
                                </p>
                                <p style="margin: 0; font-size: 16px; color: #1e293b;">
                                    <strong>Password:</strong> <span style="color: #059669;">${safePassword}</span>
                                </p>
                            </div>

                            <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="margin-bottom: 32px;">
                                <tr>
                                    <td align="center">
                                        <a href="https://www.senguntharinbusiness.in" style="display: inline-block; background-color: #059669; color: #ffffff; font-size: 16px; font-weight: 600; text-decoration: none; padding: 14px 32px; border-radius: 6px;">Login to Portal</a>
                                    </td>
                                </tr>
                            </table>

                            <div style="background-color: #fffbeb; border: 1px solid #fde68a; border-radius: 8px; padding: 20px;">
                                <h4 style="margin: 0 0 12px; font-size: 15px; font-weight: 600; color: #92400e;">Security Notice</h4>
                                <p style="margin: 0 0 12px; font-size: 14px; line-height: 1.5; color: #92400e;">
                                    For your security, please change your password immediately after your first login.
                                </p>
                                <ol style="margin: 0; padding-left: 20px; font-size: 14px; line-height: 1.6; color: #92400e;">
                                    <li>Go to <strong>Dashboard</strong></li>
                                    <li>Click <strong>Profile</strong> &gt; <strong>Settings</strong></li>
                                    <li>Select the <strong>Security</strong> tab</li>
                                    <li>Click <strong>Change Password</strong></li>
                                </ol>
                            </div>
                        </td>
                    </tr>
                    
                    <!-- Footer -->
                    <tr>
                        <td style="background-color: #f9fafb; padding: 24px 40px; border-top: 1px solid #f3f4f6; text-align: center;">
                            <p style="margin: 0 0 8px; font-size: 14px; color: #6b7280;">
                                Need help? Contact us at <a href="mailto:sibconnect2025@gmail.com" style="color: #059669; text-decoration: none;">sibconnect2025@gmail.com</a>
                            </p>
                            <p style="margin: 0; font-size: 12px; color: #9ca3af;">
                                &copy; ${new Date().getFullYear()} Sengundhar in Business. All rights reserved.
                            </p>
                        </td>
                    </tr>
                </table>
            </td>
        </tr>
    </table>
</body>
</html>
`;
};

export const getPasswordResetTemplate = (resetLink) => {
  const safeResetLink = sanitizeHttpUrl(resetLink) || "#";
  return `
<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Reset Your Password</title>
</head>
<body style="margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f3f4f6; color: #111827;">
    <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background-color: #f3f4f6; padding: 40px 20px;">
        <tr>
            <td align="center">
                <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="max-width: 600px; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06);">
                    <!-- Header -->
                    <tr>
                        <td style="background-color: #ffffff; padding: 32px 40px; border-bottom: 1px solid #f3f4f6; text-align: center;">
                            <img src="https://www.senguntharinbusiness.in/assets/logo.webp" alt="SIB Logo" style="height: 60px; width: auto; max-width: 100%; display: block; margin: 0 auto;">
                        </td>
                    </tr>
                    
                    <!-- Content -->
                    <tr>
                        <td style="padding: 40px;">
                            <h1 style="margin: 0 0 24px; font-size: 24px; font-weight: 700; color: #111827; text-align: center;">Reset Your Password</h1>
                            
                            <p style="margin: 0 0 24px; font-size: 16px; line-height: 1.6; color: #4b5563; text-align: center;">
                                We received a request to reset your password for your SIB Portal account. You can securely reset it by clicking the button below.
                            </p>

                            <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="margin-bottom: 32px; margin-top: 16px;">
                                <tr>
                                    <td align="center">
                                        <a href="${safeResetLink}" style="display: inline-block; background-color: #059669; color: #ffffff; font-size: 16px; font-weight: 600; text-decoration: none; padding: 14px 32px; border-radius: 6px;">Reset My Password</a>
                                    </td>
                                </tr>
                            </table>

                            <p style="margin: 0 0 16px; font-size: 14px; line-height: 1.6; color: #6b7280; text-align: center;">
                                If you didn't request a password reset, you can safely ignore this email. Your password will remain unchanged.
                            </p>
                        </td>
                    </tr>
                    
                    <!-- Footer -->
                    <tr>
                        <td style="background-color: #f9fafb; padding: 24px 40px; border-top: 1px solid #f3f4f6; text-align: center;">
                            <p style="margin: 0 0 8px; font-size: 14px; color: #6b7280;">
                                Need help? Contact us at <a href="mailto:sibconnect2025@gmail.com" style="color: #059669; text-decoration: none;">sibconnect2025@gmail.com</a>
                            </p>
                            <p style="margin: 0; font-size: 12px; color: #9ca3af;">
                                &copy; ${new Date().getFullYear()} Sengundhar in Business. All rights reserved.
                            </p>
                        </td>
                    </tr>
                </table>
            </td>
        </tr>
    </table>
</body>
</html>
`;
};

export const getAnnouncementTemplate = (header, content) => {
    const safeHeader = escapeHtml(header);
    // Escape HTML first, then convert plain text line breaks into HTML breaks
    const safeHtmlContent = escapeHtml(content).replace(/\r?\n/g, '<br/>');

    return `
<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${safeHeader}</title>
</head>
<body style="margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f3f4f6; color: #111827;">
    <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background-color: #f3f4f6; padding: 40px 16px;">
        <tr>
            <td align="center">
                <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="max-width: 600px; background-color: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.08), 0 2px 4px -1px rgba(0, 0, 0, 0.04); border: 1px solid #e5e7eb;">
                    <!-- Brand Header with Official Logo -->
                    <tr>
                        <td style="background-color: #ffffff; padding: 32px 32px 24px; border-bottom: 1px solid #f3f4f6; text-align: center;">
                            <img src="https://www.senguntharinbusiness.in/assets/logo.webp" alt="SIB Logo" width="68" height="68" style="height: 68px; width: 68px; display: block; margin: 0 auto; object-fit: contain;">
                            <div style="margin-top: 10px; font-size: 13px; font-weight: 800; color: #b45309; text-transform: uppercase; letter-spacing: 2px;">Sengunthar In Business</div>
                            <div style="font-size: 11px; font-weight: 600; color: #9ca3af; text-transform: uppercase; letter-spacing: 1px; margin-top: 3px;">Official Chapter Broadcast</div>
                        </td>
                    </tr>
                    
                    <!-- Content Area -->
                    <tr>
                        <td style="padding: 32px;">
                            <div style="margin-bottom: 20px;">
                                <h1 style="margin: 0; font-size: 20px; font-weight: 800; color: #111827; text-align: left; border-left: 4px solid #f59e0b; padding-left: 14px; line-height: 1.4;">
                                    ${safeHeader}
                                </h1>
                            </div>
                            
                            <div style="font-size: 15px; line-height: 1.7; color: #374151; text-align: left; background-color: #fafaf9; border: 1px solid #f0f0ef; border-radius: 12px; padding: 20px; white-space: pre-wrap;">
                                ${safeHtmlContent}
                            </div>

                            <div style="margin-top: 24px; text-align: center;">
                                <a href="https://senguntharinbusiness.in" style="display: inline-block; background-color: #f59e0b; color: #111827; font-weight: 700; font-size: 13px; text-decoration: none; padding: 12px 28px; border-radius: 8px; box-shadow: 0 2px 4px rgba(245, 158, 11, 0.2);">
                                    Open SIB Portal
                                </a>
                            </div>
                        </td>
                    </tr>
                    
                    <!-- Footer -->
                    <tr>
                        <td style="background-color: #f9fafb; padding: 24px 32px; border-top: 1px solid #f3f4f6; text-align: center;">
                            <p style="margin: 0 0 8px; font-size: 13px; color: #6b7280;">
                                Questions or support? Contact us at <a href="mailto:sibconnect2025@gmail.com" style="color: #b45309; font-weight: 600; text-decoration: none;">sibconnect2025@gmail.com</a>
                            </p>
                            <p style="margin: 0; font-size: 11px; color: #9ca3af;">
                                &copy; ${new Date().getFullYear()} Sengunthar In Business. All rights reserved.
                            </p>
                        </td>
                    </tr>
                </table>
            </td>
        </tr>
    </table>
</body>
</html>
`;
};

export const getContactAutoReplyTemplate = ({
  name = "",
  email = "",
  phone = "",
  business = "",
  message = "",
  submissionDate = ""
} = {}) => {
  const cleanName = String(name || "").trim() || "Valued Guest";
  const cleanEmail = String(email || "").trim();
  const cleanPhone = String(phone || "").trim() || "Not provided";
  const cleanBusiness = String(business || "").trim() || "Not provided";
  const cleanMessage = String(message || "").trim();
  const cleanDate =
    String(submissionDate || "").trim() ||
    new Date().toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      dateStyle: "full",
      timeStyle: "medium"
    });

  const safeName = escapeHtml(cleanName);
  const safeEmail = escapeHtml(cleanEmail);
  const safePhone = escapeHtml(cleanPhone);
  const safeBusiness = escapeHtml(cleanBusiness);
  const safeDate = escapeHtml(cleanDate);
  const safeMessageHtml = escapeHtml(cleanMessage).replace(/\r?\n/g, "<br/>");

  const subject = "Thank You for Contacting Sengunthar In Business (SIB)";

  const text = [
    `Dear ${cleanName},`,
    "",
    "Thank you for reaching out to Sengunthar In Business (SIB).",
    "We have received your inquiry and a member of our leadership team will review your message and get back to you shortly.",
    "",
    "YOUR INQUIRY SUMMARY",
    "----------------------------------------",
    `Submitted On:  ${cleanDate}`,
    `Full Name:     ${cleanName}`,
    `Email Address: ${cleanEmail || "Not provided"}`,
    `Phone Number:  ${cleanPhone}`,
    `Business Name: ${cleanBusiness}`,
    "",
    "Message:",
    cleanMessage,
    "----------------------------------------",
    "",
    "Need immediate assistance?",
    "Call Us:        +91 98427 61144 (tel:+919842761144)",
    "WhatsApp Us:    https://wa.me/919842761144",
    "Explore Portal: https://www.senguntharinbusiness.in",
    "",
    "Warm regards,",
    "Sengunthar In Business (SIB) Team",
    "Erode, Tamil Nadu",
    "Email: senguntharinbusinesserode@gmail.com"
  ].join("\n");

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${subject}</title>
</head>
<body style="margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f9f7f3; color: #1f2937;">
  <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background-color: #f9f7f3; padding: 36px 16px;">
    <tr>
      <td align="center">
        <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="max-width: 600px; background-color: #ffffff; border-radius: 12px; overflow: hidden; border: 1px solid #e5e7eb; box-shadow: 0 4px 12px rgba(10, 35, 66, 0.08);">
          <!-- Header -->
          <tr>
            <td style="background-color: #0a2342; padding: 30px 32px 26px; text-align: center; border-bottom: 4px solid #d4b896;">
              <img src="https://www.senguntharinbusiness.in/assets/logo.webp" alt="Sengunthar In Business Logo" style="height: 58px; width: auto; max-width: 100%; display: block; margin: 0 auto 14px auto;">
              <div style="font-size: 12px; font-weight: 700; color: #d4b896; text-transform: uppercase; letter-spacing: 2px; margin-bottom: 6px;">
                Sengunthar In Business
              </div>
              <h1 style="margin: 0; font-size: 22px; font-weight: 700; color: #ffffff; line-height: 1.3;">
                Thank You for Reaching Out
              </h1>
            </td>
          </tr>

          <!-- Content -->
          <tr>
            <td style="padding: 32px 32px 28px;">
              <p style="margin: 0 0 14px; font-size: 16px; font-weight: 700; color: #0a2342;">
                Dear ${safeName},
              </p>
              <p style="margin: 0 0 24px; font-size: 15px; line-height: 1.65; color: #374151;">
                Thank you for contacting <strong>Sengunthar In Business (SIB)</strong>. We have received your inquiry and our leadership team will review your details and connect with you shortly.
              </p>

              <!-- Inquiry Summary -->
              <div style="background-color: #f9f7f3; border: 1px solid #e5e7eb; border-left: 4px solid #d4b896; border-radius: 8px; padding: 20px; margin-bottom: 26px;">
                <div style="font-size: 12px; font-weight: 700; color: #0a2342; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 14px;">
                  Your Inquiry Summary
                </div>
                <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="border-collapse: collapse;">
                  <tr>
                    <td style="padding: 7px 0; border-bottom: 1px solid #e5e7eb; color: #6b7280; font-size: 13px; font-weight: 600; width: 130px; vertical-align: top;">Submitted On:</td>
                    <td style="padding: 7px 0; border-bottom: 1px solid #e5e7eb; color: #111827; font-size: 13px; font-weight: 600;">${safeDate}</td>
                  </tr>
                  <tr>
                    <td style="padding: 7px 0; border-bottom: 1px solid #e5e7eb; color: #6b7280; font-size: 13px; font-weight: 600; vertical-align: top;">Full Name:</td>
                    <td style="padding: 7px 0; border-bottom: 1px solid #e5e7eb; color: #111827; font-size: 13px; font-weight: 600;">${safeName}</td>
                  </tr>
                  <tr>
                    <td style="padding: 7px 0; border-bottom: 1px solid #e5e7eb; color: #6b7280; font-size: 13px; font-weight: 600; vertical-align: top;">Email Address:</td>
                    <td style="padding: 7px 0; border-bottom: 1px solid #e5e7eb; color: #111827; font-size: 13px;">${safeEmail || "Not provided"}</td>
                  </tr>
                  <tr>
                    <td style="padding: 7px 0; border-bottom: 1px solid #e5e7eb; color: #6b7280; font-size: 13px; font-weight: 600; vertical-align: top;">Phone Number:</td>
                    <td style="padding: 7px 0; border-bottom: 1px solid #e5e7eb; color: #111827; font-size: 13px;">${safePhone}</td>
                  </tr>
                  <tr>
                    <td style="padding: 7px 0; border-bottom: 1px solid #e5e7eb; color: #6b7280; font-size: 13px; font-weight: 600; vertical-align: top;">Business Name:</td>
                    <td style="padding: 7px 0; border-bottom: 1px solid #e5e7eb; color: #111827; font-size: 13px;">${safeBusiness}</td>
                  </tr>
                  <tr>
                    <td colspan="2" style="padding: 12px 0 4px; color: #6b7280; font-size: 13px; font-weight: 600;">Message:</td>
                  </tr>
                  <tr>
                    <td colspan="2" style="background-color: #ffffff; border: 1px solid #e5e7eb; border-radius: 6px; padding: 12px 14px; color: #374151; font-size: 13px; line-height: 1.6;">
                      ${safeMessageHtml}
                    </td>
                  </tr>
                </table>
              </div>

              <!-- CTAs -->
              <div style="text-align: center; padding-top: 4px;">
                <p style="margin: 0 0 16px; font-size: 14px; font-weight: 600; color: #0a2342;">
                  Connect With Us Directly
                </p>
                <table width="100%" cellpadding="0" cellspacing="0" role="presentation">
                  <tr>
                    <td align="center">
                      <a href="https://wa.me/919842761144" style="display: inline-block; background-color: #d4b896; color: #0a2342; font-size: 13px; font-weight: 700; text-decoration: none; padding: 11px 20px; border-radius: 8px; margin: 4px 5px;">
                        WhatsApp Us
                      </a>
                      <a href="tel:+919842761144" style="display: inline-block; background-color: #0a2342; color: #ffffff; font-size: 13px; font-weight: 700; text-decoration: none; padding: 11px 20px; border-radius: 8px; margin: 4px 5px;">
                        Call +91 98427 61144
                      </a>
                      <a href="https://www.senguntharinbusiness.in" style="display: inline-block; background-color: #ffffff; color: #0a2342; border: 1.5px solid #0a2342; font-size: 13px; font-weight: 700; text-decoration: none; padding: 10px 20px; border-radius: 8px; margin: 4px 5px;">
                        Explore Portal
                      </a>
                    </td>
                  </tr>
                </table>
              </div>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color: #0a2342; padding: 20px 32px; text-align: center;">
              <p style="margin: 0 0 6px; font-size: 13px; color: #d4b896; font-weight: 600;">
                Sengunthar In Business &bull; Erode, Tamil Nadu
              </p>
              <p style="margin: 0 0 6px; font-size: 12px; color: #e5e7eb;">
                <a href="mailto:senguntharinbusinesserode@gmail.com" style="color: #ffffff; text-decoration: none;">senguntharinbusinesserode@gmail.com</a>
                &nbsp;|&nbsp;
                <a href="https://www.senguntharinbusiness.in" style="color: #d4b896; text-decoration: none;">www.senguntharinbusiness.in</a>
              </p>
              <p style="margin: 0; font-size: 11px; color: #9ca3af;">
                &copy; ${new Date().getFullYear()} Sengunthar In Business. All rights reserved.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, text, html };
};

export const getEmailUpdatedResetTemplate = ({
  username = "",
  newEmail = "",
  resetLink = ""
} = {}) => {
  const cleanUsername = String(username || "").trim() || "Member";
  const cleanNewEmail = String(newEmail || "").trim();
  const cleanResetLink = String(resetLink || "").trim();

  const safeUsername = escapeHtml(cleanUsername);
  const safeNewEmail = escapeHtml(cleanNewEmail);
  const safeResetLink = escapeHtml(cleanResetLink);
  const safeResetHref = sanitizeHttpUrl(cleanResetLink) || "#";

  const subject = "Your SIB Portal Login Email Has Been Updated";

  const text = [
    `Dear ${cleanUsername},`,
    "",
    "Your Sengunthar In Business (SIB) Portal login email address has been updated by an administrator.",
    "",
    `Updated Login Email: ${cleanNewEmail}`,
    "",
    "If you already have a password set on your account, your existing password remains valid and you can sign in immediately using your updated email address (or registered mobile number).",
    "",
    "If you need to set a new password or reset your current password, use the link below:",
    cleanResetLink,
    "",
    "All your past slips, membership ID, chapter history, and badges remain completely intact.",
    "",
    "Need help? Contact us at sibconnect2025@gmail.com",
    "Portal: https://www.senguntharinbusiness.in",
    "",
    "Regards,",
    "Sengunthar In Business (SIB) Team"
  ].join("\n");

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${subject}</title>
</head>
<body style="margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f9f7f3; color: #1f2937;">
  <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background-color: #f9f7f3; padding: 36px 16px;">
    <tr>
      <td align="center">
        <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="max-width: 600px; background-color: #ffffff; border-radius: 12px; overflow: hidden; border: 1px solid #e5e7eb; box-shadow: 0 4px 12px rgba(10, 35, 66, 0.08);">
          <!-- Header -->
          <tr>
            <td style="background-color: #0a2342; padding: 30px 32px 26px; text-align: center; border-bottom: 4px solid #d4b896;">
              <img src="https://www.senguntharinbusiness.in/assets/logo.webp" alt="Sengunthar In Business Logo" style="height: 58px; width: auto; max-width: 100%; display: block; margin: 0 auto 14px auto;">
              <div style="font-size: 12px; font-weight: 700; color: #d4b896; text-transform: uppercase; letter-spacing: 2px; margin-bottom: 6px;">
                Sengunthar In Business
              </div>
              <h1 style="margin: 0; font-size: 22px; font-weight: 700; color: #ffffff; line-height: 1.3;">
                Login Email Updated
              </h1>
            </td>
          </tr>

          <!-- Content -->
          <tr>
            <td style="padding: 32px 32px 28px;">
              <p style="margin: 0 0 14px; font-size: 16px; font-weight: 700; color: #0a2342;">
                Dear ${safeUsername},
              </p>
              <p style="margin: 0 0 20px; font-size: 15px; line-height: 1.65; color: #374151;">
                Your <strong>Sengunthar In Business (SIB) Portal</strong> login email address has been updated by an administrator.
              </p>

              <div style="background-color: #f9f7f3; border: 1px solid #e5e7eb; border-left: 4px solid #d4b896; border-radius: 8px; padding: 18px 20px; margin-bottom: 22px;">
                <div style="font-size: 11px; font-weight: 700; color: #6b7280; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 6px;">
                  Updated Login Email
                </div>
                <div style="font-size: 16px; font-weight: 700; color: #059669; word-break: break-all;">
                  ${safeNewEmail}
                </div>
              </div>

              <p style="margin: 0 0 24px; font-size: 14px; line-height: 1.6; color: #4b5563;">
                Your existing password remains valid if already set, so you can sign in immediately with your updated email address. If you would like to set a new password or reset your current password, click the button below:
              </p>

              <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="margin-bottom: 24px;">
                <tr>
                  <td align="center">
                    <a href="${safeResetHref}" style="display: inline-block; background-color: #059669; color: #ffffff; font-size: 15px; font-weight: 700; text-decoration: none; padding: 14px 32px; border-radius: 8px;">
                      Set / Reset Password
                    </a>
                  </td>
                </tr>
              </table>

              <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px 16px; margin-bottom: 18px;">
                <p style="margin: 0 0 6px; font-size: 12px; font-weight: 600; color: #475569;">
                  If the button above does not work, copy and paste this link into your browser:
                </p>
                <p style="margin: 0; font-size: 12px; color: #059669; word-break: break-all;">
                  <a href="${safeResetHref}" style="color: #059669; text-decoration: underline;">${safeResetLink}</a>
                </p>
              </div>

              <p style="margin: 0; font-size: 13px; line-height: 1.5; color: #6b7280;">
                All of your membership details, chapter records, referrals, and business history remain unchanged. If you did not expect this update, please contact your chapter coordinator or reach out to us immediately.
              </p>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color: #0a2342; padding: 20px 32px; text-align: center;">
              <p style="margin: 0 0 6px; font-size: 13px; color: #d4b896; font-weight: 600;">
                Sengunthar In Business
              </p>
              <p style="margin: 0 0 6px; font-size: 12px; color: #e5e7eb;">
                <a href="mailto:sibconnect2025@gmail.com" style="color: #ffffff; text-decoration: none;">sibconnect2025@gmail.com</a>
                &nbsp;|&nbsp;
                <a href="https://www.senguntharinbusiness.in" style="color: #d4b896; text-decoration: none;">www.senguntharinbusiness.in</a>
              </p>
              <p style="margin: 0; font-size: 11px; color: #9ca3af;">
                &copy; ${new Date().getFullYear()} Sengunthar In Business. All rights reserved.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, text, html };
};
