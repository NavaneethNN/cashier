"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { Delete, Eye, EyeOff, Loader2 } from "lucide-react";
import { cn } from "cn";
import { checkStaffId, login, type LoginState, type StaffIdCheck } from "@/actions/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const STAFF_ID = /^\d{4}$/;

const linkClass =
  "h-11 rounded-lg px-3 text-sm text-muted-foreground transition-colors hover:text-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/40 disabled:opacity-50";

/**
 * Staff sign in on a keypad, one thing on screen at a time: the 4-digit Staff ID,
 * then the 4-digit PIN, each moving on at its 4th digit. Without a PIN yet, the
 * person creates one and types it again.
 * The single admin account uses a username and password ("Administrator sign-in").
 */
export function LoginForm() {
  const [state, action, pending] = useActionState<LoginState, FormData>(login, {});
  const [mode, setMode] = useState<"staff" | "admin">("staff");

  return (
    <div className="space-y-3 sm:space-y-6">
      {mode === "staff" ? (
        <StaffLogin state={state} action={action} pending={pending} />
      ) : (
        <AdminLogin state={state} action={action} pending={pending} />
      )}
      <div className="border-t pt-1 text-center sm:pt-3">
        <button
          type="button"
          disabled={pending}
          onClick={() => setMode(mode === "staff" ? "admin" : "staff")}
          data-testid={`login-mode-${mode === "staff" ? "admin" : "staff"}`}
          className={linkClass}
        >
          {mode === "staff" ? "Administrator sign-in" : "Staff sign-in"}
        </button>
      </div>
    </div>
  );
}

type FormProps = { state: LoginState; action: (fd: FormData) => void; pending: boolean };

/** id: Staff ID · pin: the person's PIN · create / confirm: choosing a PIN at first sign-in. */
type Step = "id" | "pin" | "create" | "confirm";

const TITLES: Record<Step, string> = {
  id: "Enter your Staff ID",
  pin: "Enter your PIN",
  create: "Create a PIN",
  confirm: "Confirm your PIN",
};

function StaffLogin({ state, action, pending }: FormProps) {
  // Always starts from the Staff ID (also after switching from Administrator sign-in and back).
  const [step, setStep] = useState<Step>("id");
  const [staffId, setStaffId] = useState("");
  const [pin, setPin] = useState("");
  /** The PIN chosen at first sign-in, while it is typed again. */
  const [chosen, setChosen] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [shake, setShake] = useState(0);
  /** The Staff ID check, running while the PIN is already being typed. */
  const lookup = useRef<Promise<StaffIdCheck> | null>(null);

  // A failed attempt clears the PIN and shakes; a newly chosen PIN moves on to confirming it.
  const [seen, setSeen] = useState(state);
  if (state !== seen) {
    setSeen(state);
    if (state.username === staffId) {
      if (state.setup) {
        setStep(state.setup.confirm ? "confirm" : "create");
        setChosen(state.setup.confirm ? pin : "");
      } else if (step === "confirm") {
        setStep("create");
        setChosen("");
      }
      setPin("");
      setError(state.error ?? null);
      if (state.error) setShake((n) => n + 1);
    }
  }

  const startAgain = (message: string | null = null) => {
    lookup.current = null;
    setStep("id");
    setStaffId("");
    setPin("");
    setChosen("");
    setError(message);
    if (message) setShake((n) => n + 1);
  };

  /** Shows the PIN at once and checks the Staff ID behind it; a wrong ID comes back to the first step. */
  const enterId = async (id: string) => {
    setStep("pin");
    const check = checkStaffId(id).catch((): StaffIdCheck => ({ ok: false, error: "Unable to connect. Try again." }));
    lookup.current = check;
    const res = await check;
    if (lookup.current !== check) return; // Went back meanwhile.
    if (!res.ok) startAgain(res.error);
    else if (!res.hasPin) {
      setPin("");
      setStep("create");
    }
  };

  const enterPin = async (code: string) => {
    if (step === "pin") {
      // Typed faster than the check: only sign in once the ID is known to have a PIN.
      const check = lookup.current;
      const res = await check;
      if (lookup.current !== check || !res?.ok || !res.hasPin) return;
    }
    const fd = new FormData();
    fd.set("username", staffId);
    fd.set("password", step === "confirm" ? chosen : code);
    if (step === "confirm") fd.set("confirm", code);
    startTransition(() => action(fd));
  };

  const press = (key: string) => {
    if (pending) return;
    if (step === "id") {
      if (key === "back") return setStaffId(staffId.slice(0, -1));
      const next = staffId + key;
      setStaffId(next);
      setError(null);
      if (next.length === 4) void enterId(next);
      return;
    }
    if (pin.length === 4) return; // Being sent.
    if (key === "back") {
      if (pin) setPin(pin.slice(0, -1));
      else startAgain();
      return;
    }
    const next = pin + key;
    setPin(next);
    setError(null);
    if (next.length === 4) void enterPin(next);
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
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const value = step === "id" ? staffId : pin;
  const sending = pending || (step !== "id" && pin.length === 4);
  return (
    <div className="space-y-3 sm:space-y-6">
      <div className="text-center">
        <h1 className="text-xl font-semibold tracking-tight" aria-live="polite" data-testid="login-step">
          {TITLES[step]}
        </h1>
        <div
          key={shake}
          role="img"
          aria-label={`${value.length} of 4 digits entered`}
          data-testid={step === "id" ? "id-entry" : "pin-entry"}
          className={cn(
            "mx-auto mt-3 flex h-12 sm:mt-6 w-44 items-center justify-center gap-4 border-b-2 text-3xl font-medium tabular-nums transition-colors",
            error ? "border-destructive" : "border-primary",
            shake > 0 && "animate-[shake_0.35s_ease-in-out]",
          )}
        >
          {[...value].map((d, i) => (step === "id" ? <span key={i}>{d}</span> : <span key={i} className="size-3 rounded-full bg-foreground" />))}
        </div>
        {/* Always takes its space, so the keypad never moves under a finger. */}
        <div className="mt-3 flex min-h-10 items-start justify-center text-sm">
          {error ? (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          ) : sending ? (
            <Loader2 className="size-5 animate-spin text-primary" aria-label="Signing in" />
          ) : step === "create" ? (
            // The ID is shown here only: a mistyped one would set a colleague's PIN.
            <p className="text-muted-foreground">Choose 4 digits for Staff ID {staffId}</p>
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2" role="group" aria-label="Number pad">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
          <PadKey key={d} onPress={() => press(d)} disabled={pending}>
            {d}
          </PadKey>
        ))}
        <div className="flex items-center justify-center">
          {step !== "id" && (
            <button type="button" onClick={() => startAgain()} disabled={pending} className={linkClass} data-testid="staff-start-again">
              Back
            </button>
          )}
        </div>
        <PadKey onPress={() => press("0")} disabled={pending}>
          0
        </PadKey>
        <PadKey onPress={() => press("back")} disabled={pending} label="Delete">
          <Delete className="size-6" />
        </PadKey>
      </div>
    </div>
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
      className="flex h-14 touch-manipulation items-center justify-center rounded-xl text-2xl font-medium tabular-nums select-none transition-colors hover:bg-muted active:bg-primary/15 outline-none focus-visible:ring-3 focus-visible:ring-ring/40 disabled:opacity-50"
    >
      {children}
    </button>
  );
}

function AdminLogin({ state, action, pending }: FormProps) {
  const [showPassword, setShowPassword] = useState(false);
  // A staff attempt's error belongs to the keypad, not to this form.
  const error = state.username && STAFF_ID.test(state.username) ? null : state.error;
  return (
    <form action={action} className="space-y-5" noValidate>
      <h1 className="text-center text-xl font-semibold tracking-tight">Administrator</h1>
      {error && (
        <p role="alert" className="text-center text-sm text-destructive">
          {error}
        </p>
      )}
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
          aria-invalid={Boolean(error)}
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
            aria-invalid={Boolean(error)}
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
        {pending && <Loader2 className="animate-spin" />}
        {pending ? "Signing in…" : "Sign in"}
      </Button>
    </form>
  );
}
