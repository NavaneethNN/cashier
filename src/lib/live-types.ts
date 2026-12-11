/** Shared (client-safe) types for live, multi-device counting. */

export type LiveStage = "OPENING" | "CLOSING";

export type LiveRow = {
  productId: string;
  quantity: number | null;
  countedBy: string | null;
  /** Set while another person is counting this product right now. */
  claimedBy: string | null;
  claimDevice: string | null;
  claimedUntil: string | null;
  updatedAt: string;
};

export type LiveEntry = {
  status: "PENDING" | "OPENING_COMPLETED" | "COMPLETED";
  /** `updatedAt` of the entry (ISO). */
  version: string;
  closed: boolean;
  openingBy: string | null;
  closingBy: string | null;
};

export type LiveSnapshot = {
  /** Server time of the read: the cursor for the next poll. */
  now: string;
  entry: LiveEntry | null;
  rows: LiveRow[];
};

export type LiveWriteBody = {
  sectionId: string;
  businessDate: string;
  shift: "MORNING" | "EVENING";
  stage: LiveStage;
  device: string;
  changes: { productId: string; quantity: string | null }[];
  claim?: string | null;
};
