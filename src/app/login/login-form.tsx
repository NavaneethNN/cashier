"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { AlertCircle, Delete, Eye, EyeOff, Loader2, LogIn, ShieldCheck, UserRound } from "lucide-react";
import { cn } from "cn";
import { login, type LoginState } from "@/actions/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const STAFF_ID = /^\d{4}$/;

/**
 * Staff sign in with a 4-digit Staff ID and 4-digit PIN on a big keypad:
 * the ID moves on to the PIN by itself and the 4th PIN digit signs in.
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
    <div className="space-y-5">
      {state.error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{state.error}</span>
        </div>
      )}
      {mode === "staff" ? (
        <StaffLogin state={state} action={action} pending={pending} />
      ) : (
        <AdminLogin state={state} action={action} pending={pending} />
      )}
      <button
        type="button"
        onClick={() => setMode(mode === "staff" ? "admin" : "staff")}
        className="mx-auto flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        {mode === "staff" ? <ShieldCheck className="size-4" /> : <UserRound className="size-4" />}
        {mode === "staff" ? "Admin sign-in" : "Staff sign-in (Staff ID & PIN)"}
      </button>
    </div>
  );
}

type FormProps = { state: LoginState; action: (fd: FormData) => void; pending: boolean };

function StaffLogin({ state, action, pending }: FormProps) {
  const [staffId, setStaffId] = useState(state.username && STAFF_ID.test(state.username) ? state.username : "");
  const [pin, setPin] = useState("");
  const [field, setField] = useState<"id" | "pin">(staffId.length === 4 ? "pin" : "id");
  const [shake, setShake] = useState(0);
  // First sign-in (no PIN yet): the person chooses a PIN, then types it again.
  // A remount (Admin ↔ Staff) loses the PIN being confirmed, so it starts from choosing again.
  const [setup, setSetup] = useState<LoginState["setup"] | null>(state.setup ? { ...state.setup, confirm: false } : null);
  const [chosen, setChosen] = useState<string | null>(null);

  // A failed attempt clears the PIN and shakes it; a Staff ID without a PIN moves to choosing one.
  const [seen, setSeen] = useState(state);
  if (state !== seen) {
    setSeen(state);
    const next = state.setup && state.username === staffId ? state.setup : null;
    setSetup(next);
    // The PIN just typed is the one to confirm.
    setChosen(next?.confirm ? pin : null);
    setPin("");
    if (state.error) {
      setShake((n) => n + 1);
      setField("pin");
    }
  }

  const startAgain = () => {
    setSetup(null);
    setChosen(null);
    setStaffId("");
    setPin("");
    setField("id");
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
    if (pending) return;
    if (key === "back") {
      if (field === "pin") {
        if (pin) setPin(pin.slice(0, -1));
        else if (!setup) setField("id");
      } else setStaffId(staffId.slice(0, -1));
      return;
    }
    if (field === "id") {
      const next = (staffId + key).slice(0, 4);
      setStaffId(next);
      if (next.length === 4) setField("pin");
      return;
    }
    if (staffId.length !== 4) return setField("id");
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
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const pinLabel = setup ? (setup.confirm ? "Confirm PIN" : "New PIN") : "PIN";
  return (
    <div className="space-y-5">
      {setup && (
        <div className="rounded-xl border border-primary/30 bg-primary/5 p-3 text-sm" data-testid="pin-setup" aria-live="polite">
          <p className="font-medium">Welcome, {setup.name}</p>
          <p className="text-muted-foreground">
            {setup.confirm
              ? "Type the same PIN again to confirm it."
              : "This is your first sign-in: choose your own 4-digit PIN. Keep it to yourself."}
          </p>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <DigitBoxes
          label="Staff ID"
          value={staffId}
          active={field === "id"}
          onSelect={() => {
            if (setup) return startAgain();
            setField("id");
            setStaffId("");
            setPin("");
          }}
        />
        <DigitBoxes
          key={`${shake}:${pinLabel}`}
          label={pinLabel}
          value={pin}
          secret
          active={field === "pin"}
          shake={shake > 0}
          onSelect={() => staffId.length === 4 && setField("pin")}
        />
      </div>

      <div className="grid grid-cols-3 gap-2" aria-label="Number pad">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
          <PadKey key={d} onPress={() => press(d)} disabled={pending}>
            {d}
          </PadKey>
        ))}
        <div className="flex items-center justify-center">
          {pending && <Loader2 className="size-6 animate-spin text-primary" aria-label="Signing in" />}
        </div>
        <PadKey onPress={() => press("0")} disabled={pending}>
          0
        </PadKey>
        <PadKey onPress={() => press("back")} disabled={pending} label="Delete">
          <Delete className="size-6" />
        </PadKey>
      </div>
      {setup ? (
        <button
          type="button"
          onClick={startAgain}
          className="mx-auto block text-sm text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
        >
          Not you? Start again
        </button>
      ) : (
        <p className="text-center text-xs text-muted-foreground">
          {field === "id"
            ? "Enter your 4-digit Staff ID"
            : "Enter your 4-digit PIN — you are signed in on the last digit. First sign-in? Type the PIN you want."}
        </p>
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
        "rounded-xl border p-2.5 text-left transition-colors",
        active ? "border-primary bg-primary/5 ring-2 ring-primary/30" : "bg-background/40",
        shake && "animate-[shake_0.35s_ease-in-out]",
      )}
    >
      <span className="block text-xs font-medium text-muted-foreground">{label}</span>
      <span className="mt-1.5 flex gap-1.5" data-testid={secret ? "pin-boxes" : "id-boxes"}>
        {[0, 1, 2, 3].map((i) => (
          <span
            key={i}
            className={cn(
              "flex h-9 flex-1 items-center justify-center rounded-md border font-mono text-xl font-semibold",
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
      className="flex h-14 touch-manipulation items-center justify-center rounded-xl border bg-muted/40 text-2xl font-medium select-none transition-colors active:bg-primary/20 disabled:opacity-50"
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
        <Label htmlFor="username">Admin username</Label>
        <Input
          id="username"
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          required
          defaultValue={state.username && !STAFF_ID.test(state.username) ? state.username : ""}
          className="h-12 text-base"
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
            className="h-12 pr-12 text-base"
            aria-invalid={Boolean(state.error)}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon-lg"
            className="absolute top-1/2 right-1.5 -translate-y-1/2"
            onClick={() => setShowPassword((v) => !v)}
            aria-label={showPassword ? "Hide password" : "Show password"}
            aria-pressed={showPassword}
          >
            {showPassword ? <EyeOff /> : <Eye />}
          </Button>
        </div>
      </div>

      <Button type="submit" className="h-12 w-full text-base" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" /> : <LogIn />}
        {pending ? "Signing in…" : "Sign in"}
      </Button>
    </form>
  );
}
