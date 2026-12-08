import {
  INCIDENT_TYPE_LABELS,
  INCIDENT_TYPES,
  type IncidentReport,
  type IncidentType,
  LIFE_SAFETY_RISKS,
  type LifeSafetyRisk,
} from "@sentinel/shared";
import { type FormEvent, useState } from "react";
import { t } from "../lib/i18n";
import { buttonStyles, Card, Field, inputStyles } from "./ui";

/** Custom incident report, submitted through the Incident Intake Agent. */
export function ReportIncidentForm({ busy, onReport }: { busy: boolean; onReport: (r: IncidentReport) => void }) {
  const [type, setType] = useState<IncidentType>("food_shortage");
  const [title, setTitle] = useState("Relief camp food supplies running out");
  const [locationName, setLocationName] = useState("Southpark relief camp (fictional)");
  const [lat, setLat] = useState("13.046");
  const [lng, setLng] = useState("80.207");
  const [population, setPopulation] = useState("1500");
  const [urgency, setUrgency] = useState("3");
  const [risk, setRisk] = useState<LifeSafetyRisk>("moderate");
  const [vulnerable, setVulnerable] = useState(false);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    onReport({
      type,
      title,
      locationName,
      location: { lat: Number(lat), lng: Number(lng) },
      affectedPopulation: Number(population),
      urgency: Number(urgency),
      lifeSafetyRisk: risk,
      vulnerablePeople: vulnerable,
    });
  };

  return (
    <Card
      id="report-incident"
      title={t("Report a custom incident")}
      subtitle="Goes through the Incident Intake Agent (validation, normalisation, standard requirement template)"
    >
      <form className="grid gap-3 md:grid-cols-2 xl:grid-cols-4" onSubmit={submit}>
        <Field label={t("Type")} htmlFor="r-type">
          <select
            id="r-type"
            className={inputStyles}
            value={type}
            onChange={(e) => setType(e.target.value as IncidentType)}
          >
            {INCIDENT_TYPES.map((type) => (
              <option key={type} value={type}>
                {INCIDENT_TYPE_LABELS[type]}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("Title")} htmlFor="r-title">
          <input
            id="r-title"
            required
            minLength={3}
            maxLength={120}
            className={inputStyles}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </Field>
        <Field label={t("Location name")} htmlFor="r-loc">
          <input
            id="r-loc"
            required
            minLength={2}
            maxLength={120}
            className={inputStyles}
            value={locationName}
            onChange={(e) => setLocationName(e.target.value)}
          />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label={t("Latitude")} htmlFor="r-lat">
            <input
              id="r-lat"
              required
              inputMode="decimal"
              className={inputStyles}
              value={lat}
              onChange={(e) => setLat(e.target.value)}
            />
          </Field>
          <Field label={t("Longitude")} htmlFor="r-lng">
            <input
              id="r-lng"
              required
              inputMode="decimal"
              className={inputStyles}
              value={lng}
              onChange={(e) => setLng(e.target.value)}
            />
          </Field>
        </div>
        <Field label={t("Affected population")} htmlFor="r-pop">
          <input
            id="r-pop"
            required
            type="number"
            min={0}
            max={10000000}
            className={inputStyles}
            value={population}
            onChange={(e) => setPopulation(e.target.value)}
          />
        </Field>
        <Field label={t("Urgency (1–5)")} htmlFor="r-urg">
          <select id="r-urg" className={inputStyles} value={urgency} onChange={(e) => setUrgency(e.target.value)}>
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("Life-safety risk")} htmlFor="r-risk">
          <select
            id="r-risk"
            className={inputStyles}
            value={risk}
            onChange={(e) => setRisk(e.target.value as LifeSafetyRisk)}
          >
            {LIFE_SAFETY_RISKS.map((r) => (
              <option key={r} value={r} className="capitalize">
                {r}
              </option>
            ))}
          </select>
        </Field>
        <div className="flex items-end">
          <label htmlFor="r-vulnerable" className="flex items-center gap-2 text-xs font-medium text-slate-300">
            <input
              id="r-vulnerable"
              type="checkbox"
              className="h-4 w-4 accent-sky-500"
              checked={vulnerable}
              onChange={(e) => setVulnerable(e.target.checked)}
            />
            {t("People who cannot self-evacuate")}
          </label>
        </div>
        <div className="flex items-end">
          <button type="submit" className={buttonStyles.primary} disabled={busy}>
            {t("Submit report")}
          </button>
        </div>
      </form>
      <p className="mt-2 text-xs text-slate-500">
        Locations must lie inside the simulated area (lat 12.95–13.20, lng 80.10–80.35).
      </p>
    </Card>
  );
}
