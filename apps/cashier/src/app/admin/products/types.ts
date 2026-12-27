import type { Assignment } from "@/lib/data/products";
import type { SectionInfo } from "@/lib/data/sections";

export type ProductRow = {
  id: string;
  productName: string;
  unit: string;
  isActive: boolean;
  createdAt: string;
  sectionIds: string[];
  /** Its category, or null: not on the Stock Closing Sheet. */
  category: string | null;
};

export type { Assignment, SectionInfo };
