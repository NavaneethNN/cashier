import type { Metadata } from "next";

export const metadata: Metadata = { title: { default: "Order to your seat", template: "%s · KG Cinemas" } };

/** Guest pages (no sign-in): a phone-sized column. */
export default function GuestLayout({ children }: LayoutProps<"/q">) {
  return <div className="mx-auto flex w-full max-w-lg flex-1 flex-col px-4 py-4 pb-28">{children}</div>;
}
