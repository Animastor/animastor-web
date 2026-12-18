// The answers of imageProfile.fixture.json (the same file lies in animastor-android) as typed objects.
import fixture from './imageProfile.fixture.json';
import { ApiError } from '../../api/client';
import type { AppearanceMark, LookImageRefs, OutfitCandidatesResponse } from './heroModel';

export const imageProfileFixture = fixture;
export type OutfitCase = keyof typeof fixture.outfit_patch;
const WITH_REFERENCE: OutfitCase[] = ['pinned_person', 'pinned_auto', 'stale_outfit', 'stale_portrait', 'broken', 'feet_near_edge'];

/** GET …/looks/coat/image-refs in the given state; a pinned case pins the first candidate. */
export function lookRefs(kind?: OutfitCase, marks?: keyof typeof fixture.marks): LookImageRefs {
  const base = structuredClone(fixture.look_refs) as unknown as LookImageRefs & { outfit: OutfitCandidatesResponse };
  if (kind) Object.assign(base.outfit, structuredClone(fixture.outfit_patch[kind]));
  if (kind && WITH_REFERENCE.includes(kind)) {
    base.outfit.reference = structuredClone(fixture.outfit_reference);
    base.outfit.candidates = base.outfit.candidates.map((c, i) => ({ ...c, pinned: i === 0 }));
  }
  if (marks) { base.check_marks = true; base.marks = structuredClone(fixture.marks[marks]) as AppearanceMark[]; }
  return base;
}

export const apiError = (e: { status: number; body: { code: string; message: string } }): ApiError => new ApiError(e.body.message, e.status, e.body.code, e.body);
