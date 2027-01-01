// ─── Wire shapes ──────────────────────────────────────────────────────────────
// What the routes return, declared where both sides can import it.
//
// These were hand-typed twice — once in the handler, once in each view that
// rendered it — which is how /api/drawer/stats came to be described three
// different ways. Types only: this file is safe on both runtimes, so a
// component no longer has to reach into app/api/**/route.ts for a contract.

import type { CoreMemory, StatName, EntityType, CommitmentStatus } from "@/lib/db/models";

/** GET /api/chat/core-memory */
export interface CoreMemoryGetResponse {
  /** null when the character has no document yet, and on the client's own
   *  degraded path when the read failed and generation continues without it. */
  coreMemory:     CoreMemory | null;
  version:        number;
  updatedAt:      number;
  knownFacts:     string[];
  episodes:       string[];
  insights:       string[];
  sharedLanguage: string[];
  /** Toward others in the story, not you */
  feelings:       string[];
  /** From chats linked to this one (?linked=), in the order asked; only what this character knows there */
  elsewhere?:     Array<{ chatId: string; facts: string[]; scenes: string[] }>;
}

/** One row of GET /api/drawer/stats — null when the stat has never been set. */
export interface DrawerStat {
  name:        StatName;
  value:       number | null;
  decayRate:   number | null;
  lastUpdated: number | null;
}

/** GET /api/drawer/facts — a fact with its object already rendered for display. */
export interface DrawerFact {
  id:            number;
  predicate:     string;
  objectDisplay: string;
  confidence:    number;
  tValidStart:   number;
  tValidEnd:     number | null;
  supersededBy:  number | null;
  pinned:        boolean;
  locked:        boolean;
  /** Value is free text. A fact pointing at an entity has its wording edited on the entity. */
  editable:      boolean;
}

/** GET /api/drawer/promises — a promise, whoever made it, with that person named. */
export interface DrawerPromise {
  id:          number;
  promisor:    string;
  description: string;
  status:      "active" | "fulfilled" | "broken" | "forgotten";
  createdAt:   number;
  resolvedAt:  number | null;
}

/** GET /api/workflows — one ComfyUI template in the workflows/ directory. */
export interface WorkflowSummary {
  slug:        string;
  /** Shipped in workflows/ (read-only) or imported by the user (stored in the database) */
  source:      "bundled" | "imported";
  /** What it is for, when its mapping says */
  purpose:     "portrait" | "photo" | "scene" | "video" | null;
  /** Node types it uses: checked against ComfyUI's installed nodes */
  classTypes:  string[];
  title:       string;
  description: string | null;
  nodeCount:   number;
  /** Settings FableChat can drive on this template (from _meta.fablechat) */
  controls:    string[];
  /** Sampler defaults, when the template exposes a KSampler */
  steps:       number | null;
  cfg:         number | null;
  /** The workflow keeps its own steps, CFG and sampler; Image Studio's are not applied */
  ownSampling?: boolean;
  /** Set when the template file could not be read or parsed */
  error?:      string;
}

/** GET /api/drawer/graph — the story web. */
export interface GraphEntity {
  id: string; name: string; type: EntityType; kind: "entity";
  isCharacter: boolean; isPlayer: boolean;
}
export interface GraphCard {
  id: string; name: string; content: string;
  kind: "episode" | "insight"; importance: number; entityIds: string[];
}
export interface GraphCommitment {
  id: string; name: string; description: string; status: CommitmentStatus;
  promisorId: string; promiseeId: string | null; kind: "commitment";
}
export interface GraphPayload {
  entities:    GraphEntity[];
  literals:    Array<{ id: string; name: string }>;
  links:       Array<{ source: string; target: string; predicate: string; importance: number }>;
  cards:       GraphCard[];
  commitments: GraphCommitment[];
  bond:        Record<string, number | null>;
  mood:        { valence: number; arousal: number; dominance: number } | null;
}
