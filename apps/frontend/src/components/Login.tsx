import React, { useState } from "react";
import { LOCALES, Locale } from "@crq/shared";

export function Login({ onLogin }: { onLogin: (id: string, locale: Locale) => void }) {
  const [id, setId] = useState("rev_west_coast_1");
  const [locale, setLocale] = useState<Locale>("west_coast");
  return (
    <div className="login-wrap">
      <form
        className="login-card"
        onSubmit={(e) => {
          e.preventDefault();
          onLogin(id, locale);
        }}
      >
        <h2>Reviewer Sign-in</h2>
        <label>
          Reviewer ID
          <input
            className="input"
            value={id}
            onChange={(e) => setId(e.target.value)}
            placeholder="reviewer_id"
          />
        </label>
        <label>
          Locale
          <select
            className="select"
            value={locale}
            onChange={(e) => setLocale(e.target.value as Locale)}
          >
            {LOCALES.map((l) => (
              <option key={l} value={l}>
                {l.replace("_", " ")}
              </option>
            ))}
          </select>
        </label>
        <button className="btn" type="submit">
          Sign in
        </button>
      </form>
    </div>
  );
}
