import { readFileSync } from "node:fs";
import { resolve } from "node:path";

interface LegalSection {
  title: string;
  paragraphs: string[];
}

export interface LegalDocument {
  title: string;
  lastUpdated: string;
  summary: string;
  sections: LegalSection[];
}

export function parseLegalDocument(source: string): LegalDocument {
  const metadata: Record<string, string> = {};
  const sections: LegalSection[] = [];
  let sectionTitle: string | null = null;
  let paragraphs: string[] = [];
  let paragraphLines: string[] = [];

  const flushParagraph = () => {
    const text = paragraphLines.join(" ").trim();
    if (text) paragraphs.push(text);
    paragraphLines = [];
  };

  const flushSection = () => {
    flushParagraph();
    if (sectionTitle !== null) sections.push({ title: sectionTitle, paragraphs });
    sectionTitle = null;
    paragraphs = [];
  };

  for (const rawLine of source.replace(/\r\n?/g, "\n").split("\n")) {
    const line = rawLine.trim();
    if (line.startsWith("## ")) {
      flushSection();
      sectionTitle = line.slice(3).trim();
      continue;
    }

    if (sectionTitle === null) {
      if (!line) continue;
      const match = /^(title|updated|summary):\s*(.*)$/i.exec(line);
      if (!match) throw new Error(`Invalid legal document line: ${line}`);
      metadata[match[1].toLowerCase()] = match[2].trim();
      continue;
    }

    if (!line) {
      flushParagraph();
      continue;
    }
    paragraphLines.push(line);
  }
  flushSection();

  const title = metadata.title;
  const lastUpdated = metadata.updated;
  const summary = metadata.summary;
  if (!title || !lastUpdated || !summary) {
    throw new Error("Legal document needs title, updated and summary lines.");
  }
  if (sections.length === 0) {
    throw new Error("Legal document needs at least one '## ' section.");
  }

  return { title, lastUpdated, summary, sections };
}

const LEGAL_DIR = resolve(process.cwd(), "docs/legal");

function loadLegalDocument(fileName: string): LegalDocument {
  return parseLegalDocument(readFileSync(resolve(LEGAL_DIR, fileName), "utf8"));
}

export function loadPrivacyPolicy(): LegalDocument {
  return loadLegalDocument("privacy.txt");
}

export function loadTermsOfService(): LegalDocument {
  return loadLegalDocument("terms.txt");
}

function renderLegalHtml(doc: LegalDocument, currentPath: "/privacy" | "/terms"): string {
  const isPrivacy = currentPath === "/privacy";
  const sectionsHtml = doc.sections
    .map(
      (section) => `
      <section class="legal-section">
        <h2>${escapeHtml(section.title)}</h2>
        ${section.paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join("\n")}
      </section>`
    )
    .join("\n");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(doc.title)} - DagerBot</title>
  <style>
    :root {
      --bg: #0f172a;
      --card-bg: #1e293b;
      --text: #f8fafc;
      --text-muted: #94a3b8;
      --primary: #38bdf8;
      --primary-hover: #7dd3fc;
      --border: #334155;
    }
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      background-color: var(--bg);
      color: var(--text);
      line-height: 1.6;
      padding: 2rem 1rem;
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      align-items: center;
    }
    .container {
      width: 100%;
      max-width: 800px;
      background: var(--card-bg);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 2.5rem;
      box-shadow: 0 10px 25px rgba(0, 0, 0, 0.3);
    }
    header {
      border-bottom: 1px solid var(--border);
      padding-bottom: 1.5rem;
      margin-bottom: 2rem;
    }
    .badge {
      display: inline-block;
      font-size: 0.85rem;
      font-weight: 600;
      color: var(--primary);
      text-transform: uppercase;
      letter-spacing: 0.05em;
      margin-bottom: 0.5rem;
    }
    h1 {
      font-size: 2.25rem;
      font-weight: 700;
      margin-bottom: 0.5rem;
      color: #fff;
    }
    .meta {
      font-size: 0.9rem;
      color: var(--text-muted);
    }
    nav {
      margin-top: 1rem;
      display: flex;
      gap: 1rem;
    }
    nav a {
      color: var(--text-muted);
      text-decoration: none;
      font-weight: 500;
      font-size: 0.95rem;
      padding: 0.35rem 0.75rem;
      border-radius: 6px;
      transition: background-color 0.2s, color 0.2s;
    }
    nav a:hover {
      color: var(--text);
      background-color: rgba(255, 255, 255, 0.05);
    }
    nav a.active {
      color: var(--primary);
      background-color: rgba(56, 189, 248, 0.1);
    }
    .summary-box {
      background: rgba(56, 189, 248, 0.06);
      border-left: 4px solid var(--primary);
      padding: 1rem 1.25rem;
      border-radius: 0 8px 8px 0;
      margin-bottom: 2rem;
      font-size: 1.05rem;
      color: #e2e8f0;
    }
    .legal-section {
      margin-bottom: 2rem;
    }
    .legal-section h2 {
      font-size: 1.35rem;
      font-weight: 600;
      color: #f1f5f9;
      margin-bottom: 0.75rem;
    }
    .legal-section p {
      color: #cbd5e1;
      margin-bottom: 0.75rem;
    }
    footer {
      margin-top: 3rem;
      padding-top: 1.5rem;
      border-top: 1px solid var(--border);
      text-align: center;
      font-size: 0.85rem;
      color: var(--text-muted);
    }
  </style>
</head>
<body>
  <main class="container">
    <header>
      <span class="badge">DagerBot Documentation</span>
      <h1>${escapeHtml(doc.title)}</h1>
      <p class="meta">Last updated: ${escapeHtml(doc.lastUpdated)}</p>
      <nav>
        <a href="/privacy" class="${isPrivacy ? "active" : ""}">Privacy Policy</a>
        <a href="/terms" class="${!isPrivacy ? "active" : ""}">Terms of Service</a>
      </nav>
    </header>

    <div class="summary-box">
      ${escapeHtml(doc.summary)}
    </div>

    ${sectionsHtml}

    <footer>
      <p>&copy; ${new Date().getFullYear()} DagerBot. All rights reserved.</p>
    </footer>
  </main>
</body>
</html>`;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export function renderPrivacyPolicyHtml(): string {
  return renderLegalHtml(loadPrivacyPolicy(), "/privacy");
}

export function renderTermsOfServiceHtml(): string {
  return renderLegalHtml(loadTermsOfService(), "/terms");
}
