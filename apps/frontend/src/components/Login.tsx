import React, { useState } from "react";
import { LOCALES, Locale } from "@crq/shared";

export function Login({ onLogin }: { onLogin: (id: string, locale: Locale) => void }) {
  const [id, setId] = useState("rev_west_01");
  const [locale, setLocale] = useState<Locale>("west_coast");
  return (
    <form onSubmit={(e) => { e.preventDefault(); onLogin(id, locale); }} style={{ display: "grid", gap: 8, maxWidth: 320 }}>
      <h2>Reviewer Login</h2>
      <input value={id} onChange={(e) => setId(e.target.value)} placeholder="reviewer_id" />
      <select value={locale} onChange={(e) => setLocale(e.target.value as Locale)}>
        {LOCALES.map((l) => <option key={l} value={l}>{l}</option>)}
      </select>
      <button type="submit">Login</button>
    </form>
  );
}
