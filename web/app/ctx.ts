import type { Attacks, AttackScenario, Card, Compare, Incident, Labels, Policy, Prio, Role, Runbook, Sources } from "./lib";

/** Quyết định trên một sự cố. escalated: L1 chuyển L2; false_positive: L1 xác minh là báo nhầm. */
export type Decision = { decision: "approved" | "rejected" | "escalated" | "false_positive"; by: Role; at: number };
export type Ctx = {
  incidents: Incident[]; labels: Labels | null; policy: Policy | null; sources: Sources | null; card: Card | null;
  attacks: Attacks | null; compare: Compare | null; runbook: Runbook | null;
  role: Role; decisions: Record<string, Decision>; decide: (id: string, d: Decision["decision"] | null) => void;
  launch: (s: AttackScenario, dstIp: string, srcIp: string) => void; clearSim: () => void; simCount: number;
  stateOf: (i: Incident) => { text: string; pending: boolean; by?: string; owner: "l1" | "l2" | "none" };
  prio: (i: Incident) => Prio | null;
  roleOf: (ip: string) => string | undefined; nameOf: (ip: string) => string; famName: (f: string) => string;
  go: (page: Page, incident?: string) => void; goIncident: (id: string) => void;
  selected: string | null; setSelected: (id: string | null) => void;
  now: number; offline: boolean;
};
export type Page = "l1" | "l2" | "overview" | "incidents" | "network" | "attack" | "compare" | "labels" | "policy"
  | "model" | "runbook";
