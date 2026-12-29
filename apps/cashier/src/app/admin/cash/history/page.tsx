import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ChevronLeft, Download, UserRound } from "lucide-react";
import { cn } from "cn";
import { CashStatusBadge, OutcomeBadge } from "@/components/cash";
import { HistorySummaryCards, RangePicker } from "@/components/cash-history";
import { PageHeader } from "@/components/page-header";
import { TableSkeleton } from "@/components/skeletons";
import { SubmitButton } from "@/components/submit-button";
import { buttonVariants } from "@kg/ui/button";
import { Label } from "@kg/ui/label";
import { NativeSelect } from "@kg/ui/native-select";
import { requirePermission } from "@/lib/auth/dal";
import { formatRupees } from "@kg/core/cash";
import {
  currentResult,
  type HistoryDay,
  type HistoryRange,
  type HistorySummary,
  historyRange,
  rangeQuery,
  summarizeByPerson,
  summarizeHistory,
} from "@/lib/cash-history";
import { getCashHistory, getCashPeople, type HistoryPerson } from "@/lib/data/cash";
import { formatDate, getBusinessDate } from "@kg/core/dates";
import { toQuery } from "@/lib/search-params";

export const metadata: Metadata = { title: "Cash history" };

const PATH = "/admin/cash/history";

export default function CashHistoryPage({ searchParams }: PageProps<"/admin/cash/history">) {
  return (
    <>
      <PageHeader title="Cash history" description="Each person's shortages and excesses over a day, a month or any dates. Only locked days are added up." />
      <Suspense fallback={<TableSkeleton rows={8} columns={7} />}>
        <History searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function History({ searchParams }: Pick<PageProps<"/admin/cash/history">, "searchParams">) {
  await requirePermission("cash");
  const params = await searchParams;
  const range = historyRange(params, getBusinessDate());
  const people = await getCashPeople();
  const wanted = typeof params.person === "string" ? params.person : undefined;
  const person = people.find((p) => p.username === wanted) ?? null;
  // A link to someone who isn't (or is no longer) in the list says so, instead of showing everyone as if it were them.
  if (wanted && !person)
    return (
      <p className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground" data-testid="history-no-person">
        Nobody with Staff ID {wanted.slice(0, 20)} has cash records.{" "}
        <Link href={`${PATH}${toQuery(rangeQuery(range))}`} className="font-medium text-primary hover:underline">
          Show everyone
        </Link>
      </p>
    );
  const { days, people: inRange } = await getCashHistory({ from: range.from, to: range.to, userId: person?.userId, withUndeclared: true });
  const keep = { person: person?.username };
  return (
    <>
      {/* Inside the permission check, so nobody without cash sees a link to it while the page loads. */}
      <Link href="/admin/cash" className="inline-flex w-fit items-center gap-1 text-sm font-medium text-primary hover:underline">
        <ChevronLeft className="size-4" /> Cash & card
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <RangePicker path={PATH} range={range} keep={keep} />
        <div className="flex flex-wrap items-end gap-2">
          <PersonPicker people={people} person={person} range={range} />
          <a
            href={`/api/admin/cash/history/export${toQuery({ ...rangeQuery(range), ...keep })}`}
            className={buttonVariants({ size: "lg", variant: "outline" })}
            data-testid="history-export"
          >
            <Download /> Download Excel
          </a>
        </div>
      </div>
      <h2 className="text-lg font-semibold" data-testid="history-label">
        {person ? `${person.fullName} · ` : ""}
        {range.label}
      </h2>
      <HistorySummaryCards summary={summarizeHistory(days)} />
      {person ? <PersonDays days={days} /> : <PeopleTable days={days} people={inRange} range={range} />}
    </>
  );
}

/** Everyone, or one person (by Staff ID, so the link reads well). */
function PersonPicker({ people, person, range }: { people: HistoryPerson[]; person: HistoryPerson | null; range: HistoryRange }) {
  return (
    <form method="get" action={PATH} className="flex flex-wrap items-end gap-2 rounded-xl border bg-card p-3">
      {Object.entries(rangeQuery(range)).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
      <div className="grid gap-1.5">
        <Label htmlFor="h-person" className="text-xs text-muted-foreground">
          Person
        </Label>
        <NativeSelect id="h-person" name="person" defaultValue={person?.username ?? ""} className="w-56">
          <option value="">Everyone</option>
          {people.map((p) => (
            <option key={p.userId} value={p.username}>
              {p.fullName} ({p.username}){` · ${p.roleName}`}
              {p.isActive ? "" : " · inactive"}
            </option>
          ))}
        </NativeSelect>
      </div>
      <SubmitButton size="lg" variant="secondary">
        <UserRound /> Show
      </SubmitButton>
    </form>
  );
}

/** One row per person: their totals over the range, biggest shortage first. */
function PeopleTable({ days, people, range }: { days: HistoryDay[]; people: HistoryPerson[]; range: HistoryRange }) {
  if (people.length === 0) {
    return <p className="rounded-2xl border border-dashed p-8 text-center text-muted-foreground">No cash declared or in Vista on these days.</p>;
  }
  const byPerson = summarizeByPerson(days);
  const rows = people
    .map((p) => ({ person: p, s: byPerson.get(p.userId)! }))
    .filter((r) => r.s)
    .sort((a, b) => a.s.net - b.s.net || a.person.fullName.localeCompare(b.person.fullName));
  const total = summarizeHistory(days);
  return (
    <div className="overflow-x-auto rounded-2xl border bg-card" data-testid="history-people">
      <table className="w-full text-sm tabular-nums">
        <thead className="bg-muted/50 text-xs text-muted-foreground">
          <tr>
            <th className="px-3 py-2 text-left font-medium">Person</th>
            <th className="px-3 py-2 text-right font-medium">Declared</th>
            <th className="px-3 py-2 text-right font-medium">Locked</th>
            <th className="px-3 py-2 text-right font-medium">Shortage</th>
            <th className="px-3 py-2 text-right font-medium">Excess</th>
            <th className="px-3 py-2 text-right font-medium">Overall</th>
            <th className="px-3 py-2 text-left font-medium">Not counted</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map(({ person: p, s }) => (
            <tr key={p.userId} data-testid={`history-person-${p.username}`}>
              <td className="px-3 py-2">
                <Link href={`${PATH}${toQuery({ ...rangeQuery(range), person: p.username })}`} className="font-medium hover:underline">
                  {p.fullName}
                </Link>
                <span className="block text-xs text-muted-foreground">
                  {p.username}
                  {` · ${p.roleName}`}
                </span>
              </td>
              <td className="px-3 py-2 text-right">{s.declared}</td>
              <td className="px-3 py-2 text-right">{s.locked}</td>
              <Amount value={s.shortage} days={s.shortDays} tone="text-destructive" />
              <Amount value={s.excess} days={s.excessDays} tone="text-warning" />
              <td className="px-3 py-2 text-right">{s.locked > 0 ? <OutcomeBadge diff={s.net} /> : <span className="text-muted-foreground">—</span>}</td>
              <td className="px-3 py-2 text-xs text-muted-foreground">
                <NotCounted s={s} />
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t-2 bg-muted/30 font-medium">
          <tr>
            <td className="px-3 py-2">
              Total · {rows.length} {rows.length === 1 ? "person" : "people"}
            </td>
            <td className="px-3 py-2 text-right">{total.declared}</td>
            <td className="px-3 py-2 text-right">{total.locked}</td>
            <Amount value={total.shortage} days={total.shortDays} tone="text-destructive" />
            <Amount value={total.excess} days={total.excessDays} tone="text-warning" />
            <td className="px-3 py-2 text-right">{total.locked > 0 ? <OutcomeBadge diff={total.net} /> : "—"}</td>
            <td className="px-3 py-2 text-xs text-muted-foreground">
              <NotCounted s={total} />
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function Amount({ value, days, tone }: { value: number; days: number; tone: string }) {
  return (
    <td className="px-3 py-2 text-right">
      <span className={cn(value > 0 && tone)}>{formatRupees(value)}</span>
      <span className="block text-xs text-muted-foreground">
        {days} {days === 1 ? "day" : "days"}
      </span>
    </td>
  );
}

function NotCounted({ s }: { s: HistorySummary }) {
  const parts = [s.waiting > 0 && `${s.waiting} not locked`, s.notDeclared > 0 && `${s.notDeclared} not declared`].filter(Boolean);
  return <>{parts.length ? parts.join(" · ") : "—"}</>;
}

/** One person's days: declared against Vista, newest first. Days not locked yet show the result so far, in grey. */
function PersonDays({ days }: { days: HistoryDay[] }) {
  if (days.length === 0) {
    return <p className="rounded-2xl border border-dashed p-8 text-center text-muted-foreground">No cash declared or in Vista on these days.</p>;
  }
  return (
    <div className="overflow-x-auto rounded-2xl border bg-card" data-testid="history-days">
      <table className="w-full text-sm tabular-nums">
        <thead className="bg-muted/50 text-xs text-muted-foreground">
          <tr>
            <th className="px-3 py-2 text-left font-medium">Date</th>
            <th className="px-3 py-2 text-left font-medium">Status</th>
            <th className="px-3 py-2 text-right font-medium">Declared cash</th>
            <th className="px-3 py-2 text-right font-medium">Vista cash</th>
            <th className="px-3 py-2 text-right font-medium">Declared card</th>
            <th className="px-3 py-2 text-right font-medium">Vista card</th>
            <th className="px-3 py-2 text-right font-medium">Cash diff</th>
            <th className="px-3 py-2 text-right font-medium">Card diff</th>
            <th className="px-3 py-2 text-right font-medium">Overall</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {days.map((d) => {
            const r = currentResult(d);
            const final = d.status === "LOCKED";
            return (
              <tr key={d.businessDate} data-testid={`history-day-${d.businessDate}`}>
                <td className="px-3 py-2 whitespace-nowrap">{formatDate(d.businessDate)}</td>
                <td className="px-3 py-2">
                  <CashStatusBadge status={d.status} />
                </td>
                <td className="px-3 py-2 text-right">{d.status ? formatRupees(d.cash) : "—"}</td>
                <td className="px-3 py-2 text-right">{d.vistaCash === null ? "—" : formatRupees(d.vistaCash)}</td>
                <td className="px-3 py-2 text-right">{d.status ? formatRupees(d.card) : "—"}</td>
                <td className="px-3 py-2 text-right">{d.vistaCard === null ? "—" : formatRupees(d.vistaCard)}</td>
                <td className={cn("px-3 py-2 text-right", !final && "text-muted-foreground")}>{r ? signedRupees(r.cashDiff) : "—"}</td>
                <td className={cn("px-3 py-2 text-right", !final && "text-muted-foreground")}>{r ? signedRupees(r.cardDiff) : "—"}</td>
                <td className="px-3 py-2 text-right">
                  {r ? (
                    final ? (
                      <OutcomeBadge diff={r.overall} />
                    ) : (
                      <span className="text-xs text-muted-foreground">{signedRupees(r.overall)} so far</span>
                    )
                  ) : (
                    "—"
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const signedRupees = (diff: number) => (diff === 0 ? formatRupees(0) : `${diff < 0 ? "−" : "+"}${formatRupees(Math.abs(diff))}`);
