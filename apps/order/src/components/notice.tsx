/** A page that only says something: ordering is closed, or the link is wrong. */
export function Notice({ title, text }: { title: string; text: string }) {
  return (
    <div className="mt-10 space-y-2 text-center" data-testid="qr-closed">
      <p className="text-sm font-medium tracking-[0.2em] text-primary/80 uppercase">KG Cinemas</p>
      <h1 className="font-display text-2xl font-semibold">{title}</h1>
      <p className="text-muted-foreground">{text}</p>
    </div>
  );
}
