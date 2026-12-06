import type { Assignment } from "@/lib/data/products";
import type { SectionInfo } from "@/lib/data/sections";

export type ProductRow = {
  id: string;
  productName: string;
  unit: string;
  isActive: boolean;
  createdAt: string;
  sectionIds: string[];
};

export type { Assignment, SectionInfo };
