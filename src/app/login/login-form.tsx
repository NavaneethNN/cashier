"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { AlertCircle, ArrowLeft, Delete, Eye, EyeOff, Loader2, LogIn } from "lucide-react";
import { cn } from "cn";
import { checkStaffId, login, type LoginState } from "@/actions/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const STAFF_ID = /^\d{4}$/;

/**
 * Staff sign in on a big keypad in two steps: the 4-digit Staff ID is checked
 * and the person confirms it is them (their first name is shown), then the
 * 4-digit PIN, whose 4th digit signs in.
 * The single admin account uses a username and password ("Admin sign-in").
 */
export function LoginForm() {
  const [state, action, pending] = useActionState<LoginState, FormData>(login, {});
  const [mode, setMode] = useState<"staff" | "admin">("staff");

  // After a failed admin attempt keep the admin form; a staff ID returns to the keypad.
  const [seen, setSeen] = useState(state);
  if (state !== seen) {
    setSeen(state);
    if (state.username && !STAFF_ID.test(state.username)) setMode("admin");
  }

  return (
    <div className="space-y-6">
      <div role="tablist" aria-label="Account type" className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1">
        {(
          [
            ["staff", "Staff"],
            ["admin", "Administrator"],
          ] as const
        ).map(([m, label]) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            onClick={() => setMode(m)}
            data-testid={`login-mode-${m}`}
            className={cn(
              "h-11 rounded-lg text-sm font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/40",
              mode === m ? "bg-card text-foreground shadow-sm ring-1 ring-border" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      {mode === "admin" && <ErrorBox error={state.error} />}
      {mode === "staff" ? (
        <StaffLogin state={state} action={action} pending={pending} />
      ) : (
        <AdminLogin state={state} action={action} pending={pending} />
      )}
    </div>
  );
}

function ErrorBox({ error }: { error?: string | null }) {
  if (!error) return null;
  return (
    <div role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
      <AlertCircle className="mt-0.5 size-4 shrink-0" />
      <span>{error}</span>
    </div>
  );
}

type FormProps = { state: LoginState; action: (fd: FormData) => void; pending: boolean };

/** id: typing the Staff ID · confirm: "Is this you?" · pin: typing the PIN (or choosing one at first sign-in). */
type Step = "id" | "confirm" | "pin";

function StaffLogin({ state, action, pending }: FormProps) {
  // Always starts from the Staff ID (also after switching from Admin sign-in and back).
  const [staffId, setStaffId] = useState("");
  const [pin, setPin] = useState("");
  const [step, setStep] = useState<Step>("id");
  const [who, setWho] = useState<{ name: string; hasPin: boolean } | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shake, setShake] = useState(0);
  // First sign-in (no PIN yet): the person chooses a PIN, then types it again.
  const [setup, setSetup] = useState<LoginState["setup"] | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const field = step === "pin" ? "pin" : "id";
  const busy = pending || checking;

  // A failed attempt clears the PIN and shakes it; choosing a PIN moves on to confirming it.
  const [seen, setSeen] = useState(state);
  if (state !== seen) {
    setSeen(state);
    if (state.username === staffId) {
      const next = state.setup ?? (who && !who.hasPin ? { name: who.name, confirm: false } : null);
      setSetup(next);
      // The PIN just typed is the one to confirm.
      setChosen(state.setup?.confirm ? pin : null);
      setPin("");
      setError(state.error ?? null);
      if (state.error) setShake((n) => n + 1);
    }
  }

  const startAgain = () => {
    setSetup(null);
    setChosen(null);
    setWho(null);
    setStaffId("");
    setPin("");
    setError(null);
    setStep("id");
  };

  /** Step one: look the Staff ID up, then ask "Is this you?". */
  const check = async (id: string) => {
    setChecking(true);
    setError(null);
    try {
      const res = await checkStaffId(id);
      if (res.ok) {
        setWho({ name: res.name, hasPin: res.hasPin });
        setStep("confirm");
      } else {
        setError(res.error);
        setStaffId("");
        setShake((n) => n + 1);
      }
    } catch {
      setError("Unable to connect. Try again.");
      setStaffId("");
    } finally {
      setChecking(false);
    }
  };

  /** "Yes, that's me": on to the PIN (or to choosing one at first sign-in). */
  const confirmed = () => {
    if (!who) return;
    setSetup(who.hasPin ? null : { name: who.name, confirm: false });
    setChosen(null);
    setPin("");
    setError(null);
    setStep("pin");
  };

  const submit = (id: string, code: string) => {
    const fd = new FormData();
    fd.set("username", id);
    if (setup?.confirm && chosen) {
      fd.set("password", chosen);
      fd.set("confirm", code);
    } else fd.set("password", code);
    startTransition(() => action(fd));
  };

  const press = (key: string) => {
    if (busy) return;
    if (step === "confirm") {
      if (key === "enter") confirmed();
      else if (key === "back") startAgain();
      return;
    }
    if (key === "enter") return;
    if (key === "back") {
      if (step === "pin") {
        if (pin) setPin(pin.slice(0, -1));
        else if (!chosen) startAgain();
      } else setStaffId(staffId.slice(0, -1));
      return;
    }
    if (step === "id") {
      const next = (staffId + key).slice(0, 4);
      setStaffId(next);
      setError(null);
      if (next.length === 4) void check(next);
      return;
    }
    const next = (pin + key).slice(0, 4);
    setPin(next);
    if (next.length === 4) submit(staffId, next);
  };

  // Physical keyboards (desktop, tablets with keyboards) work too.
  const pressRef = useRef(press);
  useEffect(() => {
    pressRef.current = press;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^\d$/.test(e.key)) pressRef.current(e.key);
      else if (e.key === "Backspace") pressRef.current("back");
      else if (e.key === "Enter") pressRef.current("enter");
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const pinLabel = setup ? (chosen ? "Confirm PIN" : "New PIN") : "PIN";
  return (
    <div className="space-y-5">
      <ErrorBox error={error} />
      {step === "pin" && setup && (
        <div className="rounded-lg border bg-muted/50 px-3 py-2.5 text-sm" data-testid="pin-setup" aria-live="polite">
          <p className="font-medium">{chosen ? "Confirm your PIN" : `Set your PIN, ${setup.name}`}</p>
          <p className="text-muted-foreground">{chosen ? "Re-enter the 4-digit PIN." : "Choose a 4-digit PIN."}</p>
        </div>
      )}

      {step === "confirm" && who ? (
        <div className="space-y-4" data-testid="staff-id-confirm" aria-live="polite">
          <div className="flex items-center gap-3 rounded-xl border bg-card p-4">
            <span className="grid size-12 shrink-0 place-items-center rounded-full bg-primary/10 text-lg font-semibold text-primary">
              {who.name.charAt(0).toUpperCase()}
            </span>
            <div className="min-w-0">
              <p className="truncate text-lg font-semibold" data-testid="staff-id-name">
                {who.name}
              </p>
              <p className="text-sm text-muted-foreground">
                Staff ID <span className="font-mono text-foreground">{staffId}</span>
              </p>
            </div>
          </div>
          <Button size="lg" className="h-12 w-full rounded-xl text-base" onClick={confirmed} data-testid="staff-id-yes" autoFocus>
            Continue
          </Button>
          <Button size="lg" variant="ghost" className="h-12 w-full rounded-xl text-muted-foreground" onClick={startAgain} data-testid="staff-id-no">
            <ArrowLeft /> Use a different Staff ID
          </Button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            <DigitBoxes key={`id:${shake}`} label="Staff ID" value={staffId} active={field === "id"} shake={shake > 0 && step === "id"} onSelect={startAgain} />
            <DigitBoxes
              key={`${shake}:${pinLabel}`}
              label={pinLabel}
              value={pin}
              secret
              active={field === "pin"}
              shake={shake > 0 && step === "pin"}
              onSelect={() => {}}
            />
          </div>

          <div className="grid grid-cols-3 gap-2.5" aria-label="Number pad">
            {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
              <PadKey key={d} onPress={() => press(d)} disabled={busy}>
                {d}
              </PadKey>
            ))}
            <div className="flex items-center justify-center">
              {busy && <Loader2 className="size-6 animate-spin text-primary" aria-label={checking ? "Checking Staff ID" : "Signing in"} />}
            </div>
            <PadKey onPress={() => press("0")} disabled={busy}>
              0
            </PadKey>
            <PadKey onPress={() => press("back")} disabled={busy} label="Delete">
              <Delete className="size-6" />
            </PadKey>
          </div>
          {step === "pin" && (
            <button
              type="button"
              onClick={startAgain}
              className="mx-auto flex h-11 items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/40"
              data-testid="staff-start-again"
            >
              <ArrowLeft className="size-4" /> {who ? `Not ${who.name}?` : "Change Staff ID"}
            </button>
          )}
        </>
      )}
    </div>
  );
}

function DigitBoxes({
  label,
  value,
  secret = false,
  active,
  shake = false,
  onSelect,
}: {
  label: string;
  value: string;
  secret?: boolean;
  active: boolean;
  shake?: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-label={`${label}: ${value.length} of 4 digits entered`}
      aria-current={active ? "true" : undefined}
      className={cn(
        "rounded-xl border bg-card p-2.5 text-left transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/40",
        active ? "border-primary ring-2 ring-primary/20" : "bg-muted/40 text-muted-foreground",
        shake && "animate-[shake_0.35s_ease-in-out]",
      )}
    >
      <span className="block text-xs font-medium text-muted-foreground">{label}</span>
      <span className="mt-1.5 flex gap-1.5" data-testid={secret ? "pin-boxes" : "id-boxes"}>
        {[0, 1, 2, 3].map((i) => (
          <span
            key={i}
            className={cn(
              "flex h-11 flex-1 items-center justify-center rounded-lg border bg-background font-mono text-xl font-semibold text-foreground",
              i === value.length && active ? "border-primary" : "border-border",
            )}
          >
            {value[i] ? (secret ? <span className="size-2.5 rounded-full bg-foreground" /> : value[i]) : ""}
          </span>
        ))}
      </span>
    </button>
  );
}

function PadKey({
  children,
  onPress,
  disabled,
  label,
}: {
  children: React.ReactNode;
  onPress: () => void;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <button
      type="button"
      // Fire on pointer down: snappier on phones and no double-tap zoom.
      onPointerDown={(e) => {
        if (e.pointerType !== "mouse" || e.button === 0) {
          e.preventDefault();
          onPress();
        }
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          e.stopPropagation();
          onPress();
        }
      }}
      disabled={disabled}
      aria-label={label ?? String(children)}
      className="flex h-14 touch-manipulation items-center justify-center rounded-xl border bg-card text-2xl font-medium tabular-nums shadow-xs select-none transition-colors hover:bg-muted active:bg-primary/15 outline-none focus-visible:ring-3 focus-visible:ring-ring/40 disabled:opacity-50"
    >
      {children}
    </button>
  );
}

function AdminLogin({ state, action, pending }: FormProps) {
  const [showPassword, setShowPassword] = useState(false);
  return (
    <form action={action} className="space-y-5" noValidate>
      <div className="space-y-2">
        <Label htmlFor="username">Username</Label>
        <Input
          id="username"
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          required
          defaultValue={state.username && !STAFF_ID.test(state.username) ? state.username : ""}
          className="h-12 rounded-xl px-3.5 text-base"
          aria-invalid={Boolean(state.error)}
          autoFocus
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="password">Password</Label>
        <div className="relative">
          <Input
            id="password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            required
            className="h-12 rounded-xl px-3.5 pr-12 text-base"
            aria-invalid={Boolean(state.error)}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon-lg"
            className="absolute top-1/2 right-1.5 size-10 -translate-y-1/2 rounded-lg text-muted-foreground"
            onClick={() => setShowPassword((v) => !v)}
            aria-label={showPassword ? "Hide password" : "Show password"}
            aria-pressed={showPassword}
          >
            {showPassword ? <EyeOff /> : <Eye />}
          </Button>
        </div>
      </div>

      <Button type="submit" className="h-12 w-full rounded-xl text-base" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" /> : <LogIn />}
        {pending ? "Signing in…" : "Sign in"}
      </Button>
    </form>
  );
}
