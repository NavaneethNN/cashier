import type { Delivery, SeatRow } from "@kg/qr/seats";

/** A show the guest can order for, with its times as ISO strings (it crosses from the server page). */
export type Show = { id: string; title: string; startsAt: string; intervalAt: string | null; endsAt: string; deliveries: Delivery[] };

/** The screen the QR code is on, as the guest page needs it. */
export type ScreenView = { name: string; rows: SeatRow[]; blocked: string[] };
