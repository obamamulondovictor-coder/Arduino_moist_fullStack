import { Link } from "react-router";

type Section = {
  heading: string;
  paragraphs?: string[];
  bullets?: string[];
};

type LegalDoc = {
  title: string;
  updated: string;
  intro: string;
  sections: Section[];
};

const CONTACT_EMAIL = "obamamulondo6@gmail.com";
const SITE_URL = "https://smart-irrigation-rw.de5.net";

const privacyDoc: LegalDoc = {
  title: "Privacy Policy",
  updated: "December 23, 2026",
  intro:
    "AgriSense (\"we\", \"us\", \"our\") respects your privacy. This Privacy Policy explains what information we collect when you use the AgriSense smart irrigation web application available at " +
    SITE_URL +
    ", how we use and protect it, and the choices you have. By using the service you agree to the practices described here.",
  sections: [
    {
      heading: "1. Information We Collect",
      paragraphs: [
        "We collect only the information needed to provide and secure the smart irrigation service.",
      ],
      bullets: [
        "Account information: your name, email address, and profile details when you register or sign in.",
        "Sign-in information: when you choose Google or GitHub sign-in, we receive your name, email address, and a stable account identifier from that provider. We do not receive your Google or GitHub password.",
        "Verification codes: one-time email verification codes you request, which are stored in hashed form.",
        "Device and sensor data: soil moisture readings, pump state, firmware version, and other telemetry reported by your irrigation devices.",
        "Usage and security data: session identifiers, IP address, request timestamps, and audit logs used to keep accounts and the service secure.",
      ],
    },
    {
      heading: "2. How We Use Your Information",
      bullets: [
        "To create, authenticate, and maintain your account and sessions.",
        "To display live soil moisture readings, pump status, analytics, and notifications for your devices.",
        "To deliver firmware updates and service notifications you have enabled.",
        "To send transactional emails such as verification codes, using our email delivery provider.",
        "To detect abuse, prevent unauthorized access, and diagnose errors and reliability issues.",
      ],
    },
    {
      heading: "3. Google Sign-In and Data Handling",
      paragraphs: [
        "If you sign in with Google, we use the Google OAuth 2.0 API solely to identify you and obtain your name, email address, and profile identifier. We do not use Google credentials for any other purpose, do not sell or share Google user data with third parties, and do not use it for advertising.",
        "You can revoke our access at any time from your Google Account permissions page. Revoking access stops new Google sign-ins; you can still manage or delete your AgriSense account by contacting us.",
      ],
    },
    {
      heading: "4. Sharing and Third Parties",
      paragraphs: [
        "We do not sell your personal information. We share data only with service providers that help us operate the application:",
      ],
      bullets: [
        "Database hosting for account, session, and device telemetry storage.",
        "Email delivery provider for verification codes and notifications.",
        "Cloud hosting platforms that serve the web application and backend API.",
      ],
    },
    {
      heading: "5. Data Retention and Security",
      paragraphs: [
        "We keep your information for as long as your account is active or as needed to provide the service and meet legal obligations. We use industry-standard safeguards including encrypted transport (HTTPS/TLS), hashed passwords and verification codes, and protected session tokens. No method of transmission or storage is completely secure, so we cannot guarantee absolute security.",
      ],
    },
    {
      heading: "6. Cookies and Sessions",
      paragraphs: [
        "We use session cookies or tokens to keep you signed in and to protect against cross-site request forgery. You may clear these through your browser, which will sign you out. We do not use third-party advertising or tracking cookies.",
      ],
    },
    {
      heading: "7. Your Rights and Choices",
      bullets: [
        "Access and update your account profile and notification preferences inside the application.",
        "Request a copy of, correction to, or deletion of your personal data by contacting us.",
        "Sign out at any time or revoke third-party OAuth access from your provider.",
      ],
    },
    {
      heading: "8. Children's Privacy",
      paragraphs: [
        "The service is not directed to children under 13. We do not knowingly collect personal information from children. If you believe a child has provided us with data, please contact us and we will remove it.",
      ],
    },
    {
      heading: "9. Changes to This Policy",
      paragraphs: [
        "We may update this Privacy Policy as the service evolves. We will post the revised version on this page with an updated effective date. Continued use of the service after changes means you accept the updated policy.",
      ],
    },
    {
      heading: "10. Contact Us",
      paragraphs: [
        "For privacy questions, data requests, or concerns, contact us at " + CONTACT_EMAIL + ".",
      ],
    },
  ],
};

const serviceDoc: LegalDoc = {
  title: "Terms of Service",
  updated: "December 23, 2026",
  intro:
    "These Terms of Service govern your access to and use of the AgriSense smart irrigation application at " +
    SITE_URL +
    " (the \"Service\"). By registering or using the Service you agree to these terms. If you do not agree, please do not use the Service.",
  sections: [
    {
      heading: "1. About the Service",
      paragraphs: [
        "AgriSense provides a web dashboard and backend API for monitoring soil moisture, viewing irrigation device telemetry, managing pump state notifications, and distributing firmware updates to connected irrigation hardware.",
      ],
    },
    {
      heading: "2. Eligibility and Accounts",
      bullets: [
        "You must be able to enter into a binding agreement and provide accurate account information.",
        "You are responsible for keeping your sign-in credentials secure and for activity under your account.",
        "We support email/password and third-party (Google, GitHub) sign-in. You may use only one account per person unless otherwise permitted.",
      ],
    },
    {
      heading: "3. Acceptable Use",
      bullets: [
        "Use the Service only for lawful purposes and in accordance with these terms.",
        "Do not attempt to gain unauthorized access to other accounts, devices, systems, or networks.",
        "Do not interfere with, disrupt, or overload the Service, its API, or connected devices.",
        "Do not upload malicious firmware, malware, or content that infringes the rights of others.",
      ],
    },
    {
      heading: "4. Device Data and Firmware",
      paragraphs: [
        "You are responsible for the devices you connect and for the accuracy of data they report. Firmware updates are provided to improve device operation; install them at your own discretion and ensure safe physical conditions when flashing hardware. Automated irrigation actions depend on your hardware and network connectivity, and the Service is not a substitute for appropriate monitoring and safety measures.",
      ],
    },
    {
      heading: "5. Intellectual Property",
      paragraphs: [
        "The Service, its design, software, and documentation are owned by AgriSense or its licensors. You are granted a limited, non-exclusive, non-transferable right to use the Service for its intended purpose. You retain ownership of the data you submit.",
      ],
    },
    {
      heading: "6. Service Availability and Changes",
      paragraphs: [
        "We aim to keep the Service available and reliable but do not guarantee uninterrupted operation. We may modify, suspend, or discontinue features, and may update these terms. We will notify you of material changes where appropriate.",
      ],
    },
    {
      heading: "7. Limitation of Liability",
      paragraphs: [
        "To the fullest extent permitted by law, AgriSense is not liable for indirect, incidental, or consequential damages, including crop or property loss, resulting from use of or inability to use the Service, device malfunction, network outages, or delayed notifications.",
      ],
    },
    {
      heading: "8. Termination",
      paragraphs: [
        "You may stop using the Service and request account deletion at any time. We may suspend or terminate accounts that violate these terms or pose a security or operational risk.",
      ],
    },
    {
      heading: "9. Privacy",
      paragraphs: [
        "Your use of the Service is also governed by our Privacy Policy, available at " +
        SITE_URL +
        "/privacy-policy.",
      ],
    },
    {
      heading: "10. Contact Us",
      paragraphs: [
        "Questions about these terms can be sent to " + CONTACT_EMAIL + ".",
      ],
    },
  ],
};

function LegalPage({ doc, otherHref, otherLabel }: { doc: LegalDoc; otherHref: string; otherLabel: string }) {
  return (
    <div
      className="min-h-screen w-full px-4 py-10"
      style={{
        backgroundColor: "var(--surface-soft)",
        color: "var(--text)",
      }}
    >
      <div
        className="mx-auto max-w-3xl rounded-2xl border p-6 sm:p-10"
        style={{
          backgroundColor: "var(--surface)",
          borderColor: "var(--border)",
          boxShadow: "var(--shell-shadow)",
        }}
      >
        <header className="mb-8 border-b pb-6" style={{ borderColor: "var(--border)" }}>
          <div className="mb-4 flex items-center justify-between gap-4">
            <Link
              to="/"
              className="text-sm font-medium underline-offset-4 hover:underline"
              style={{ color: "var(--accent)" }}
            >
              &larr; Back to AgriSense
            </Link>
            <Link
              to={otherHref}
              className="text-sm font-medium underline-offset-4 hover:underline"
              style={{ color: "var(--accent)" }}
            >
              {otherLabel}
            </Link>
          </div>
          <h1 className="text-3xl font-bold tracking-tight">{doc.title}</h1>
          <p className="mt-2 text-sm" style={{ color: "var(--text-muted)" }}>
            Last updated: {doc.updated}
          </p>
          <p className="mt-4 leading-relaxed" style={{ color: "var(--text-muted)" }}>
            {doc.intro}
          </p>
        </header>

        <main className="space-y-7">
          {doc.sections.map((section) => (
            <section key={section.heading}>
              <h2 className="text-lg font-semibold">{section.heading}</h2>
              {section.paragraphs?.map((p, i) => (
                <p key={i} className="mt-2 leading-relaxed" style={{ color: "var(--text-muted)" }}>
                  {p}
                </p>
              ))}
              {section.bullets && (
                <ul className="mt-2 list-disc space-y-1.5 pl-5 leading-relaxed" style={{ color: "var(--text-muted)" }}>
                  {section.bullets.map((b, i) => (
                    <li key={i}>{b}</li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </main>

        <footer
          className="mt-10 border-t pt-6 text-sm"
          style={{ borderColor: "var(--border)", color: "var(--text-soft)" }}
        >
          AgriSense Smart Irrigation &middot;{" "}
          <a href={`mailto:${CONTACT_EMAIL}`} style={{ color: "var(--accent)" }}>
            {CONTACT_EMAIL}
          </a>
        </footer>
      </div>
    </div>
  );
}

export function PrivacyPolicy() {
  return <LegalPage doc={privacyDoc} otherHref="/service-link" otherLabel="Terms of Service" />;
}

export function ServiceLink() {
  return <LegalPage doc={serviceDoc} otherHref="/privacy-policy" otherLabel="Privacy Policy" />;
}
