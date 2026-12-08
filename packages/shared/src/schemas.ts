import { z } from "zod";
import { INCIDENT_TYPES, LIFE_SAFETY_RISKS, RESOURCE_CATEGORIES } from "./domain.js";

/** Identifier format used for every server-generated id (e.g. INC-0004, D-MED, R-04). */
const IdSchema = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .regex(/^[A-Za-z0-9_-]+$/, "Identifier may only contain letters, digits, '-' and '_'");

export const IncidentTypeSchema = z.enum(INCIDENT_TYPES);
export const ResourceCategorySchema = z.enum(RESOURCE_CATEGORIES);
export const LifeSafetyRiskSchema = z.enum(LIFE_SAFETY_RISKS);

export const GeoPointSchema = z.strictObject({
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
});

export const ResourceRequirementSchema = z.strictObject({
  category: ResourceCategorySchema,
  quantity: z.number().int().min(1).max(1000),
});

const SafeText = (min: number, max: number) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    // Reject control characters; the UI renders text safely but logs/exports should stay clean.
    // biome-ignore lint/suspicious/noControlCharactersInRegex: matching control characters is the point of this check.
    .refine((value) => !/[\u0000-\u001f\u007f]/.test(value), "Text contains control characters");

/** Raw incident report accepted by the Incident Intake Agent. */
export const IncidentReportSchema = z.strictObject({
  type: IncidentTypeSchema,
  title: SafeText(3, 120),
  locationName: SafeText(2, 120),
  location: GeoPointSchema,
  affectedPopulation: z.number().int().min(0).max(10_000_000),
  urgency: z.number().int().min(1).max(5),
  lifeSafetyRisk: LifeSafetyRiskSchema.default("none"),
  /** People who cannot protect or evacuate themselves (patients, elderly, young children, trapped casualties). */
  vulnerablePeople: z.boolean().default(false),
  /** Optional: when omitted the Intake Agent applies the standard template for the type. */
  requirements: z.array(ResourceRequirementSchema).max(6).optional(),
  reportedAt: z.iso.datetime().optional(),
});
export type IncidentReport = z.input<typeof IncidentReportSchema>;
export type NormalizedIncidentReport = z.output<typeof IncidentReportSchema>;

export const SimulationEventInputSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("new_critical_emergency"),
    /** Optional custom report; defaults to the scripted structural-collapse scenario. */
    incident: IncidentReportSchema.optional(),
  }),
  z.strictObject({
    type: z.literal("road_closure"),
    roadId: IdSchema,
    reason: SafeText(3, 160).optional(),
  }),
  z.strictObject({
    type: z.literal("depot_stock_out"),
    depotId: IdSchema,
    category: ResourceCategorySchema,
  }),
  z.strictObject({
    type: z.literal("resource_unavailable"),
    depotId: IdSchema,
    category: ResourceCategorySchema,
    quantity: z.number().int().min(1).max(1000),
  }),
  z.strictObject({
    type: z.literal("incident_resolved"),
    incidentId: IdSchema,
  }),
]);
export type SimulationEventInput = z.infer<typeof SimulationEventInputSchema>;

export const IdParamSchema = IdSchema;

export const HistoryQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export interface ApiSuccess<T> {
  ok: true;
  data: T;
}

export interface ApiErrorBody {
  ok: false;
  error: {
    code: string;
    message: string;
    details?: Array<{ path: string; message: string }>;
    /** Present when a coordinator run was recorded (and rejected) for this request. */
    runId?: string;
  };
}

export type ApiResponse<T> = ApiSuccess<T> | ApiErrorBody;
