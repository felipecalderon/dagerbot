// Note: self-check for legal page parsing and rendering from the text files.

import assert from "node:assert/strict";
import {
  loadPrivacyPolicy,
  loadTermsOfService,
  parseLegalDocument,
  renderPrivacyPolicyHtml,
  renderTermsOfServiceHtml,
} from "../http/views/legalPages.js";

const privacy = loadPrivacyPolicy();
assert.equal(privacy.title, "Política de Privacidad del Antro");
assert.equal(privacy.lastUpdated, "2026-12-24");
assert.equal(privacy.sections.length, 6);
assert.equal(privacy.sections[0].title, "1. Qué datos junta el Dager");
assert.match(privacy.sections[0].paragraphs[0], /^IDs de Discord:/);

const terms = loadTermsOfService();
assert.equal(terms.title, "Términos de Servicio del Antro");
assert.equal(terms.sections.length, 7);
assert.equal(terms.sections[6].title, "7. Reglas de la casa");

const parsed = parseLegalDocument(
  [
    "title: Sample",
    "updated: 2026-01-02",
    "summary: Short summary.",
    "",
    "## One",
    "First line",
    "wrapped line.",
    "",
    "Second paragraph.",
  ].join("\r\n")
);
assert.deepEqual(parsed, {
  title: "Sample",
  lastUpdated: "2026-01-02",
  summary: "Short summary.",
  sections: [
    {
      title: "One",
      paragraphs: ["First line wrapped line.", "Second paragraph."],
    },
  ],
});

assert.throws(() => parseLegalDocument("title: Missing fields"), /title, updated and summary/);
assert.throws(
  () => parseLegalDocument("title: A\nupdated: B\nsummary: C\n"),
  /at least one/
);

const privacyHtml = renderPrivacyPolicyHtml();
assert.match(privacyHtml, /<title>Política de Privacidad del Antro - DagerBot<\/title>/);
assert.match(privacyHtml, /<h2>1\. Qué datos junta el Dager<\/h2>/);
assert.match(privacyHtml, /class="active">Privacy Policy/);

const termsHtml = renderTermsOfServiceHtml();
assert.match(termsHtml, /<title>Términos de Servicio del Antro - DagerBot<\/title>/);
assert.match(termsHtml, /<h2>7\. Reglas de la casa<\/h2>/);

console.log("legal pages checks passed");
