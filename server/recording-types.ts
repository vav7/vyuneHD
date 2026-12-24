/** Wire contract shared with the player. Media IDs remain provider-scoped. */
export type Provider = 'itunes' | 'deezer' | 'yt' | 'saavn';
export type Ref = { provider: Provider; kind: 'track' | 'artist' | 'album' | 'video'; id: string };
export type Credit = { name: string; roles: string[]; refs: Ref[] };
export type Release = { ref: Ref; title: string; cover: string | null; track?: number; disc?: number };
export interface RecordingMetadata {
  recordingId?: string;
  revision?: number;
  status?: 'provisional' | 'verified' | 'conflict';
  aliases?: Ref[];
  credits?: Credit[];
  releases?: Release[];
  release?: Ref;
  provenance?: { ref: Ref; reason: string }[];
}
export interface Selection {
  recordingId: string;
  entryId: string;
  release?: Ref;
  intent: 'studio' | 'selectedEdition' | 'exactVideo';
  selectedMedia?: Ref;
}
export interface Decision {
  recordingId: string;
  revision: number;
  media: Ref;
  relation: 'sameRecording' | 'officialVideo' | 'selectedPerformance';
  timing: 'same' | 'mapped' | 'different' | 'unknown';
  reasons: string[];
}
