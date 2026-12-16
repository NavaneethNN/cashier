import { LogOut } from "lucide-react"
import { logout } from "@/actions/auth"
import { SubmitButton } from "@/components/submit-button"

export function LogoutButton({ className, iconOnly = false }: { className?: string; iconOnly?: boolean }) {
  return (
    <form action={logout} className={className}>
      <SubmitButton variant="outline" size={iconOnly ? "icon-lg" : "lg"} aria-label="Log out">
        <LogOut />
        {!iconOnly && "Log out"}
      </SubmitButton>
    </form>
  )
}
